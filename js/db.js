// FA 4 IT — js/db.js
// Tout ce qui touche au stockage sur l'appareil (IndexedDB).
// Les autres fichiers n'utilisent IndexedDB qu'à travers les fonctions ci-dessous.
//
// La base « fa4it » contient trois « magasins » (des sortes de tiroirs) :
// - blocs    : un enregistrement par bloc, avec tout son contenu ;
// - traces   : (v17) les trajectoires de barre des mesures vidéo, une par série filmée.
//              Elles pèsent 90 % des données mais aucun écran ne les affiche : rangées à part,
//              elles ne sont plus relues à chaque écran. Dans le bloc, la mesure garde
//              seulement leur numéro (serie.vbt.trace) ;
// - reglages : des petites valeurs (ex. date de la dernière sauvegarde), la copie de
//              secours faite avant chaque import ou effacement et, depuis la v23 :
//              · les séances libres, une par enregistrement (clé « libre: » + identifiant) ;
//              · les pas, un enregistrement par jour (clé « pas: » + date).
//
// Pourquoi pas un magasin à part pour les séances libres et les pas ? Il faudrait augmenter
// VERSION_BASE, et l'app d'avant (v22) ne pourrait alors plus ouvrir la base si l'on devait y
// revenir (voir mise-a-jour.md, « En cas de problème »). Ainsi, elle les ignore simplement.
//
// Les autres fichiers ne voient pas la différence : on peut toujours enregistrer un bloc
// dont une mesure contient sa trajectoire (serie.vbt.trajectoire) ; elle est rangée à part
// au moment de l'écriture. L'export, lui, remet chaque trajectoire dans sa mesure.
//
// Règle d'or pour les futures versions : ne jamais changer NOM_BASE, et
// n'augmenter VERSION_BASE qu'avec une migration écrite dans onupgradeneeded.

import { compter } from './modele.js';

const NOM_BASE = 'fa4it';
const VERSION_BASE = 2;   // v17 : magasin « traces » (migration plus bas)
const CLE_COPIE = 'copieDeSecours';
const CLE_RESUME_COPIE = 'copieDeSecoursResume';   // date, raison, nombres : sans relire la copie entière
const PREFIXE_LIBRE = 'libre:';   // v23 : une séance libre par enregistrement de « reglages »
const PREFIXE_PAS = 'pas:';       // v23 : les pas d'un jour par enregistrement de « reglages »

/** Tous les enregistrements dont la clé commence par ce préfixe. */
const commencantPar = (prefixe) => IDBKeyRange.bound(prefixe, `${prefixe}\uffff`);

let promesseBase = null;

/* --------------------------------------------------------------------------
   Ouverture de la base (une seule fois, puis réutilisée)
   -------------------------------------------------------------------------- */

function ouvrirBase() {
  if (promesseBase) return promesseBase;

  promesseBase = new Promise((resoudre, rejeter) => {
    if (!('indexedDB' in window)) {
      rejeter(new Error('Ce navigateur ne permet pas d’enregistrer des données.'));
      return;
    }

    const demande = indexedDB.open(NOM_BASE, VERSION_BASE);

    // Appelé à la toute première ouverture (ou quand VERSION_BASE augmente) :
    // on crée les magasins, puis on migre les données d'une version précédente.
    // Tout se passe dans une seule transaction : si quoi que ce soit échoue,
    // la base reste exactement comme avant (version 1, données intactes).
    demande.onupgradeneeded = (evenement) => {
      const base = demande.result;
      const transaction = demande.transaction;
      if (!base.objectStoreNames.contains('blocs')) {
        base.createObjectStore('blocs', { keyPath: 'id' });
      }
      if (!base.objectStoreNames.contains('reglages')) {
        base.createObjectStore('reglages', { keyPath: 'cle' });
      }
      if (!base.objectStoreNames.contains('traces')) {
        base.createObjectStore('traces', { keyPath: 'id' });
      }
      if (evenement.oldVersion >= 1 && evenement.oldVersion < 2) {
        migrerVersTraces(transaction);
      }
    };

    demande.onsuccess = () => {
      const base = demande.result;
      // Si une version plus récente de l'app doit modifier la base, on la laisse faire.
      base.onversionchange = () => base.close();
      resoudre(base);
    };

    demande.onerror = () => rejeter(demande.error);
    demande.onblocked = () => console.warn('Base bloquée : fermez les autres onglets de FA 4 IT.');
  });

  // En cas d'échec, on permettra un nouvel essai au prochain appel.
  promesseBase.catch(() => {
    promesseBase = null;
  });

  return promesseBase;
}

/**
 * Migration v1 → v2 (v17) : chaque trajectoire quitte son bloc pour le magasin « traces ».
 * Le résumé de la copie de secours est aussi préparé (l'écran Sauvegarde n'a plus à la relire).
 */
function migrerVersTraces(transaction) {
  const blocs = transaction.objectStore('blocs');
  const traces = transaction.objectStore('traces');
  const reglages = transaction.objectStore('reglages');
  blocs.openCursor().onsuccess = (evenement) => {
    const curseur = evenement.target.result;
    if (!curseur) return;
    const bloc = curseur.value;
    for (const trace of sortirTraces(bloc)) traces.put(trace);
    curseur.update(bloc);
    curseur.continue();
  };
  const lectureCopie = reglages.get(CLE_COPIE);
  lectureCopie.onsuccess = () => {
    const copie = lectureCopie.result?.valeur;
    if (copie?.blocs) reglages.put({ cle: CLE_RESUME_COPIE, valeur: resumeCopie(copie) });
  };
}

/* --------------------------------------------------------------------------
   Trajectoires (magasin « traces »)
   -------------------------------------------------------------------------- */

/** Toutes les mesures vidéo d'un bloc (séries et échauffement). */
function mesuresDuBloc(bloc) {
  const mesures = [];
  for (const semaine of bloc?.semaines ?? []) {
    for (const jour of semaine.jours ?? []) {
      for (const exercice of jour.exercices ?? []) {
        for (const serie of [...(exercice.series ?? []), ...(exercice.echauffement ?? [])]) {
          if (serie?.vbt && typeof serie.vbt === 'object') mesures.push(serie.vbt);
        }
      }
    }
  }
  return mesures;
}

/** Numéros des trajectoires dont un bloc a besoin. */
function tracesDuBloc(bloc) {
  return new Set(mesuresDuBloc(bloc).map((vbt) => vbt.trace).filter(Boolean));
}

function nouvelIdTrace() {
  return window.crypto?.randomUUID?.() ?? `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Sort les trajectoires d'un bloc (le bloc est modifié) et renvoie celles à ranger dans « traces ».
 * Une mesure qui a déjà un numéro le garde.
 */
function sortirTraces(bloc) {
  const aRanger = [];
  for (const vbt of mesuresDuBloc(bloc)) {
    if (vbt.trajectoire && typeof vbt.trajectoire === 'object') {
      const id = typeof vbt.trace === 'string' && vbt.trace ? vbt.trace : nouvelIdTrace();
      aRanger.push({ ...vbt.trajectoire, id });
      vbt.trace = id;
    }
    delete vbt.trajectoire;
  }
  return aRanger;
}

/** Remet chaque trajectoire dans sa mesure (pour l'export et la copie de secours). */
function remettreTraces(bloc, parId) {
  for (const vbt of mesuresDuBloc(bloc)) {
    const trace = vbt.trace ? parId.get(vbt.trace) : null;
    if (trace) {
      const { id, ...trajectoire } = trace;
      vbt.trajectoire = trajectoire;
    }
    delete vbt.trace;
  }
  return bloc;
}

/** Blocs complets (trajectoires remises dans les mesures), du plus récent au plus ancien. */
function completerBlocs(blocs, traces) {
  const parId = new Map(traces.map((trace) => [trace.id, trace]));
  return blocs
    .map((bloc) => remettreTraces(bloc, parId))
    .sort((a, b) => (b.dateDebut ?? '').localeCompare(a.dateDebut ?? ''));
}

/** Résumé de la copie de secours : ce que l'écran Sauvegarde affiche. */
function resumeCopie(copie) {
  return { date: copie.date, raison: copie.raison, total: compter(copie.blocs, copie) };
}

/* --------------------------------------------------------------------------
   Deux outils pour attendre la fin d'une opération IndexedDB
   -------------------------------------------------------------------------- */

/** Attend le résultat d'une lecture. */
function attendre(demande) {
  return new Promise((resoudre, rejeter) => {
    demande.onsuccess = () => resoudre(demande.result);
    demande.onerror = () => rejeter(demande.error);
  });
}

/** Attend qu'une écriture soit réellement enregistrée sur l'appareil. */
function terminer(transaction) {
  return new Promise((resoudre, rejeter) => {
    transaction.oncomplete = () => resoudre();
    transaction.onerror = () => rejeter(transaction.error);
    transaction.onabort = () => rejeter(transaction.error ?? new Error('Enregistrement annulé.'));
  });
}

/* --------------------------------------------------------------------------
   Blocs
   -------------------------------------------------------------------------- */

/** Tous les blocs, du plus récent au plus ancien (selon la date de début). */
export async function lireBlocs() {
  const base = await ouvrirBase();
  const blocs = await attendre(base.transaction('blocs').objectStore('blocs').getAll());
  return blocs.sort((a, b) => (b.dateDebut ?? '').localeCompare(a.dateDebut ?? ''));
}

/** Un bloc précis, ou undefined s'il n'existe pas. */
export async function lireBloc(id) {
  const base = await ouvrirBase();
  return attendre(base.transaction('blocs').objectStore('blocs').get(id));
}

/**
 * Tout ce que contient l'app : { blocs, seancesLibres, pas }, les blocs AVEC leurs trajectoires
 * remises dans les mesures (serie.vbt.trajectoire), comme avant la v17. Plus lent que lireBlocs :
 * seulement pour l'export et la copie de secours.
 */
export async function lireTout() {
  const base = await ouvrirBase();
  return lireToutDans(base.transaction(['blocs', 'traces', 'reglages']));
}

/** La même lecture, dans une transaction déjà ouverte : sert aussi au « worker » qui prépare l'export. */
export async function lireToutDans(transaction) {
  const reglages = transaction.objectStore('reglages');
  const [blocs, traces, libres, pas] = await Promise.all([
    attendre(transaction.objectStore('blocs').getAll()),
    attendre(transaction.objectStore('traces').getAll()),
    attendre(reglages.getAll(commencantPar(PREFIXE_LIBRE))),
    attendre(reglages.getAll(commencantPar(PREFIXE_PAS))),
  ]);
  return rassembler(blocs, traces, libres, pas);
}

/** Met en forme ce qui vient d'être lu dans la base (libres et pas : enregistrements { cle, valeur }). */
function rassembler(blocs, traces, libres, pas) {
  return {
    blocs: completerBlocs(blocs, traces),
    seancesLibres: rangerLibres(libres),
    pas: pas.map(({ valeur }) => valeur),   // la base les rend par clé, donc par date
  };
}

/** La trajectoire d'une mesure ({ pas, x, y }), ou null. */
export async function lireTrace(id) {
  if (!id) return null;
  const base = await ouvrirBase();
  const trace = await attendre(base.transaction('traces').objectStore('traces').get(id));
  if (!trace) return null;
  const { id: _numero, ...trajectoire } = trace;
  return trajectoire;
}

/**
 * Écrit un bloc et tient le magasin « traces » à jour, dans la même transaction :
 * nouvelles trajectoires rangées, celles que le bloc n'utilise plus (série remesurée,
 * retirée…) supprimées. « avant » = numéros utilisés par la version précédente du bloc.
 */
function ecrireBloc(transaction, bloc, avant) {
  const traces = transaction.objectStore('traces');
  for (const trace of sortirTraces(bloc)) traces.put(trace);
  transaction.objectStore('blocs').put(bloc);
  const apres = tracesDuBloc(bloc);
  for (const id of avant) {
    if (!apres.has(id)) traces.delete(id);
  }
}

/** Crée ou met à jour un bloc complet. */
export async function enregistrerBloc(bloc) {
  const base = await ouvrirBase();
  bloc.modifieLe = new Date().toISOString();
  const transaction = base.transaction(['blocs', 'traces'], 'readwrite');
  const lecture = transaction.objectStore('blocs').get(bloc.id);
  lecture.onsuccess = () => ecrireBloc(transaction, bloc, tracesDuBloc(lecture.result));
  await terminer(transaction);
  return bloc;
}

/**
 * Lit un bloc, le modifie et l'enregistre, en une seule opération.
 * « modification » est une fonction qui reçoit le bloc et le change ;
 * ce qu'elle renvoie est renvoyé à la fin.
 * Comme tout se passe dans une seule transaction, deux saisies très
 * rapprochées passent l'une après l'autre, sans s'écraser.
 */
export async function modifierBloc(id, modification) {
  const base = await ouvrirBase();
  return new Promise((resoudre, rejeter) => {
    const transaction = base.transaction(['blocs', 'traces'], 'readwrite');
    const magasin = transaction.objectStore('blocs');
    let resultat;
    let probleme = null;

    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const bloc = lecture.result;
      if (!bloc) {
        probleme = new Error('Ce bloc n’existe plus.');
        transaction.abort();
        return;
      }
      try {
        const avant = tracesDuBloc(bloc);
        resultat = modification(bloc);
        bloc.modifieLe = new Date().toISOString();
        ecrireBloc(transaction, bloc, avant);
      } catch (erreur) {
        probleme = erreur;
        transaction.abort();
      }
    };

    transaction.oncomplete = () => resoudre(resultat);
    transaction.onerror = () => rejeter(probleme ?? transaction.error);
    transaction.onabort = () => rejeter(probleme ?? transaction.error ?? new Error('Enregistrement annulé.'));
  });
}

/** Supprime un bloc (et ses trajectoires). */
export async function supprimerBloc(id) {
  const base = await ouvrirBase();
  const transaction = base.transaction(['blocs', 'traces'], 'readwrite');
  const lecture = transaction.objectStore('blocs').get(id);
  lecture.onsuccess = () => {
    for (const trace of tracesDuBloc(lecture.result)) transaction.objectStore('traces').delete(trace);
    transaction.objectStore('blocs').delete(id);
  };
  await terminer(transaction);
}

/**
 * Remplace les blocs dans une transaction déjà ouverte sur « blocs » et « traces » :
 * trajectoires rangées à part, puis suppression de celles que plus aucun bloc n'utilise.
 */
function remplacerDansTransaction(transaction, blocs) {
  const magasinBlocs = transaction.objectStore('blocs');
  const magasinTraces = transaction.objectStore('traces');
  magasinBlocs.clear();
  const utilisees = new Set();
  for (const bloc of blocs) {
    for (const trace of sortirTraces(bloc)) magasinTraces.put(trace);
    magasinBlocs.put(bloc);
    for (const id of tracesDuBloc(bloc)) utilisees.add(id);
  }
  const cles = magasinTraces.getAllKeys();
  cles.onsuccess = () => {
    for (const cle of cles.result) {
      if (!utilisees.has(cle)) magasinTraces.delete(cle);
    }
  };
}

/** Remplace tous les enregistrements d'un préfixe par une nouvelle liste (dans une transaction ouverte sur « reglages »). */
function remplacerEnregistrements(transaction, prefixe, liste, identifiant) {
  const reglages = transaction.objectStore('reglages');
  reglages.delete(commencantPar(prefixe));
  for (const valeur of liste) reglages.put({ cle: prefixe + valeur[identifiant], valeur });
}

/** Remplace blocs, séances libres et pas dans une transaction ouverte sur les trois magasins. */
function toutRemplacerDans(transaction, { blocs, seancesLibres = null, pas = null }) {
  remplacerDansTransaction(transaction, blocs);
  if (seancesLibres) remplacerEnregistrements(transaction, PREFIXE_LIBRE, seancesLibres, 'id');
  if (pas) remplacerEnregistrements(transaction, PREFIXE_PAS, pas, 'date');
}

/**
 * Remplace toutes les données de l'app : { blocs, seancesLibres, pas }.
 * Une liste absente (null : fichier d'avant la v23) laisse telles quelles celles de l'app.
 * C'est « tout ou rien » : si une écriture échoue, les anciennes données restent intactes.
 */
export async function remplacerTout(donnees) {
  const base = await ouvrirBase();
  const transaction = base.transaction(['blocs', 'traces', 'reglages'], 'readwrite');
  toutRemplacerDans(transaction, donnees);
  await terminer(transaction);
}

/* --------------------------------------------------------------------------
   Séances libres (v23)
   -------------------------------------------------------------------------- */

/** Enregistrements { cle, valeur } → séances, de la plus récente à la plus ancienne. */
function rangerLibres(enregistrements) {
  return enregistrements
    .map(({ valeur }) => valeur)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.creeLe ?? '').localeCompare(a.creeLe ?? ''));
}

/** Toutes les séances libres, de la plus récente à la plus ancienne. */
export async function lireSeancesLibres() {
  const base = await ouvrirBase();
  return rangerLibres(await attendre(base.transaction('reglages').objectStore('reglages').getAll(commencantPar(PREFIXE_LIBRE))));
}

/** Une séance libre, ou null si elle n'existe pas (encore). */
export function lireSeanceLibre(id) {
  return lireReglage(PREFIXE_LIBRE + id);
}

export async function enregistrerSeanceLibre(seance) {
  seance.modifieLe = new Date().toISOString();
  await ecrireReglage(PREFIXE_LIBRE + seance.id, seance);
  return seance;
}

/**
 * Lit une séance libre, la modifie et l'enregistre en une seule opération (comme modifierBloc).
 * « creer » : fonction qui fournit une séance neuve si elle n'existe pas encore ; sans elle,
 * une séance absente est une erreur. Renvoie { seance, nouvelle }.
 */
export async function modifierSeanceLibre(id, modification, { creer = null } = {}) {
  const base = await ouvrirBase();
  return new Promise((resoudre, rejeter) => {
    const transaction = base.transaction('reglages', 'readwrite');
    const reglages = transaction.objectStore('reglages');
    let resultat = null;
    let probleme = null;

    const lecture = reglages.get(PREFIXE_LIBRE + id);
    lecture.onsuccess = () => {
      try {
        const seance = lecture.result?.valeur ?? creer?.();
        if (!seance) throw new Error('Cette séance n’existe plus.');
        modification(seance);
        seance.modifieLe = new Date().toISOString();
        reglages.put({ cle: PREFIXE_LIBRE + id, valeur: seance });
        resultat = { seance, nouvelle: !lecture.result };
      } catch (erreur) {
        probleme = erreur;
        transaction.abort();
      }
    };

    transaction.oncomplete = () => resoudre(resultat);
    transaction.onerror = () => rejeter(probleme ?? transaction.error);
    transaction.onabort = () => rejeter(probleme ?? transaction.error ?? new Error('Enregistrement annulé.'));
  });
}

export function supprimerSeanceLibre(id) {
  return supprimerReglage(PREFIXE_LIBRE + id);
}

/* --------------------------------------------------------------------------
   Pas (v23)
   -------------------------------------------------------------------------- */

/** Les pas de chaque jour connu, du plus ancien au plus récent : [{ date, nombre }]. */
export async function lirePas() {
  const base = await ouvrirBase();
  const enregistrements = await attendre(base.transaction('reglages').objectStore('reglages').getAll(commencantPar(PREFIXE_PAS)));
  return enregistrements.map(({ valeur }) => valeur);
}

/**
 * Écrit les pas de plusieurs jours, en une seule opération. « nombre » null efface le jour.
 * Renvoie ce que ces jours valaient avant, sous la même forme : de quoi tout annuler.
 */
export async function enregistrerPas(jours) {
  const base = await ouvrirBase();
  const transaction = base.transaction('reglages', 'readwrite');
  const reglages = transaction.objectStore('reglages');
  const avant = [];
  for (const { date, nombre } of jours) {
    const cle = PREFIXE_PAS + date;
    const lecture = reglages.get(cle);
    lecture.onsuccess = () => {
      avant.push({ date, nombre: lecture.result?.valeur.nombre ?? null });
      if (nombre === null) reglages.delete(cle);
      else reglages.put({ cle, valeur: { date, nombre } });
    };
  }
  await terminer(transaction);
  return avant;
}

/* --------------------------------------------------------------------------
   Réglages (petites valeurs)
   -------------------------------------------------------------------------- */

export async function lireReglage(cle, valeurParDefaut = null) {
  const base = await ouvrirBase();
  const enregistrement = await attendre(base.transaction('reglages').objectStore('reglages').get(cle));
  return enregistrement ? enregistrement.valeur : valeurParDefaut;
}

export async function ecrireReglage(cle, valeur) {
  const base = await ouvrirBase();
  const transaction = base.transaction('reglages', 'readwrite');
  transaction.objectStore('reglages').put({ cle, valeur });
  await terminer(transaction);
}

async function supprimerReglage(cle) {
  const base = await ouvrirBase();
  const transaction = base.transaction('reglages', 'readwrite');
  transaction.objectStore('reglages').delete(cle);
  await terminer(transaction);
}

/* --------------------------------------------------------------------------
   Copie de secours
   Juste avant une opération qui remplace des données (import du coach, import
   d'une sauvegarde, exemple, effacement), l'app garde une copie de toutes les
   données dans les réglages. Une seule copie : la suivante remplace la précédente.
   Elle protège d'une fausse manœuvre, pas de la perte de l'iPhone (elle est
   stockée au même endroit que les données) : l'export reste indispensable.
   -------------------------------------------------------------------------- */

// La copie est complète (trajectoires comprises) : on peut y revenir même si
// les trajectoires actuelles ont été supprimées entre-temps.

/** Écrit la copie et son résumé (dans une transaction ouverte sur « reglages »). */
function ecrireCopie(transaction, copie) {
  const reglages = transaction.objectStore('reglages');
  reglages.put({ cle: CLE_COPIE, valeur: copie });
  reglages.put({ cle: CLE_RESUME_COPIE, valeur: resumeCopie(copie) });
}

function effacerCopie(transaction) {
  const reglages = transaction.objectStore('reglages');
  reglages.delete(CLE_COPIE);
  reglages.delete(CLE_RESUME_COPIE);
}

/** Vrai s'il n'y a ni bloc, ni séance libre, ni pas. */
const toutEstVide = ({ blocs, seancesLibres, pas }) => blocs.length + seancesLibres.length + pas.length === 0;

/** Garde une copie de toutes les données. « raison » complète la phrase « faite avant … ». */
export async function garderCopieDeSecours(raison) {
  const donnees = await lireTout();
  if (toutEstVide(donnees)) return;   // rien à protéger : la copie précédente est conservée
  const base = await ouvrirBase();
  const transaction = base.transaction('reglages', 'readwrite');
  ecrireCopie(transaction, { date: new Date().toISOString(), raison, ...donnees });
  await terminer(transaction);
}

/** La copie de secours complète ({ date, raison, blocs, seancesLibres, pas }), ou null s'il n'y en a pas. Lente : seulement pour la restaurer. */
export function lireCopieDeSecours() {
  return lireReglage(CLE_COPIE);
}

/** Ce que l'écran Sauvegarde affiche de la copie ({ date, raison, total }), ou null. Rapide. */
export async function lireResumeCopie() {
  return lireReglage(CLE_RESUME_COPIE);
}

export async function supprimerCopieDeSecours() {
  const base = await ouvrirBase();
  const transaction = base.transaction('reglages', 'readwrite');
  effacerCopie(transaction);
  await terminer(transaction);
}

/**
 * Remet la copie de secours à la place des données actuelles, en une seule
 * transaction (tout ou rien). Les données actuelles deviennent la nouvelle copie :
 * on peut donc revenir en arrière en restaurant à nouveau.
 * Une copie faite avant la v23 n'a ni séances libres ni pas : ceux de l'app sont gardés.
 */
export async function restaurerCopieDeSecours(raisonNouvelleCopie) {
  const base = await ouvrirBase();
  return new Promise((resoudre, rejeter) => {
    const transaction = base.transaction(['blocs', 'reglages', 'traces'], 'readwrite');
    const magasinBlocs = transaction.objectStore('blocs');
    const magasinReglages = transaction.objectStore('reglages');
    let copie = null;
    let probleme = null;

    const lectureCopie = magasinReglages.get(CLE_COPIE);
    lectureCopie.onsuccess = () => {
      copie = lectureCopie.result?.valeur ?? null;
      if (!copie) {
        probleme = new Error('Il n’y a pas de copie de secours.');
        transaction.abort();
        return;
      }
      const lectureActuels = magasinBlocs.getAll();
      const lectureLibres = magasinReglages.getAll(commencantPar(PREFIXE_LIBRE));
      const lecturePas = magasinReglages.getAll(commencantPar(PREFIXE_PAS));
      const lectureTraces = transaction.objectStore('traces').getAll();
      lectureTraces.onsuccess = () => {   // la dernière demandée : les autres sont déjà lues
        // Les données actuelles, trajectoires comprises, deviennent la nouvelle copie
        const actuelles = rassembler(lectureActuels.result, lectureTraces.result, lectureLibres.result, lecturePas.result);
        toutRemplacerDans(transaction, structuredClone({ blocs: copie.blocs, seancesLibres: copie.seancesLibres, pas: copie.pas }));
        if (toutEstVide(actuelles)) {
          effacerCopie(transaction);
        } else {
          ecrireCopie(transaction, { date: new Date().toISOString(), raison: raisonNouvelleCopie, ...actuelles });
        }
      };
    };

    transaction.oncomplete = () => resoudre(copie);
    transaction.onerror = () => rejeter(probleme ?? transaction.error);
    transaction.onabort = () => rejeter(probleme ?? transaction.error ?? new Error('Restauration annulée.'));
  });
}

/* --------------------------------------------------------------------------
   Protection du stockage
   -------------------------------------------------------------------------- */

/**
 * Demande à iOS de ne pas effacer automatiquement les données de l'app.
 * Il n'y a pas de fenêtre de confirmation : iOS décide seul, selon des critères
 * qui lui sont propres (l'installation sur l'écran d'accueil aide).
 */
export async function demanderStockagePersistant() {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

/** État du stockage : protection accordée ou non, espace utilisé. */
export async function etatStockage() {
  const etat = { persistant: null, utilise: null, quota: null };
  if (navigator.storage?.persisted) {
    etat.persistant = await navigator.storage.persisted();
  }
  if (navigator.storage?.estimate) {
    const estimation = await navigator.storage.estimate();
    etat.utilise = estimation.usage ?? null;
    etat.quota = estimation.quota ?? null;
  }
  return etat;
}