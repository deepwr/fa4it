// FA 4 IT — js/sauvegarde.js
// L'écran « Sauvegarde » : état des données, export, import, copie de secours,
// lien avec le Google Sheets du coach, version de l'app, protection du stockage
// et effacement.
// Fournit aussi le rappel de sauvegarde affiché dans la page Séance.
// v18 : plus de « Données d'exemple » (le bouton remplaçait toutes les données),
// de bouton « Rechercher une mise à jour » (elles s'installent seules) ni de Labo VBT.

import {
  lireBlocs, lireSeancesLibres, lirePas, lireTout, remplacerTout, lireReglage, ecrireReglage, etatStockage,
  garderCopieDeSecours, lireResumeCopie, supprimerCopieDeSecours, restaurerCopieDeSecours,
} from './db.js';
import { compter, construireSauvegarde, lireSauvegarde } from './modele.js';
import { carteReglageSheets, boutonsSheets, changementsSheets } from './sheets.js';
import { carteJours } from './bienvenue.js';
import { carteReglagesSeance } from './repos.js';
import { afficherMessage, confirmer, pluriel, formaterDateHeure, formaterTaille } from './ui.js';

const JOURS_AVANT_RAPPEL = 7;   // au-delà, l'app vous rappelle d'exporter

// Le fichier de sauvegarde est préparé juste après l'affichage de l'écran (v17 : plus avant,
// l'écran s'affiche donc tout de suite). Ainsi, l'appui sur « Exporter » ouvre immédiatement
// la feuille de partage d'iOS, qui n'accepte de s'ouvrir que juste après un appui.
let fichierPret = null;
let preparation = null;

/**
 * Prépare le fichier d'export : toutes les données, trajectoires des mesures vidéo comprises.
 * Texte compact (sans retours à la ligne) : le fichier est environ deux fois plus léger.
 */
function preparerExport() {
  fichierPret = null;
  const nom = nomDeFichier();
  preparation = (async () => {
    let contenu;
    try {
      contenu = await preparerEnArrierePlan();   // l'écran reste fluide
    } catch (erreur) {
      console.warn('Export préparé sans worker :', erreur);
      contenu = JSON.stringify(construireSauvegarde(await lireTout()));
    }
    fichierPret = new File([contenu], nom, { type: 'application/json' });
    return fichierPret;
  })();
  preparation.catch((erreur) => console.error('Préparation de l’export :', erreur));
  return preparation;
}

/** Fait préparer le fichier par js/export-worker.js, sur un autre fil que l'écran. */
function preparerEnArrierePlan() {
  return new Promise((resoudre, rejeter) => {
    const travailleur = new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' });
    travailleur.onmessage = ({ data }) => {
      travailleur.terminate();
      if (data?.blob) resoudre(data.blob); else rejeter(new Error(data?.erreur ?? 'Préparation impossible.'));
    };
    travailleur.onerror = (evenement) => {
      travailleur.terminate();
      rejeter(new Error(evenement.message || 'Worker indisponible.'));
    };
  });
}

/* --------------------------------------------------------------------------
   Petits outils
   -------------------------------------------------------------------------- */

function resumeDonnees(total) {
  const morceaux = [
    pluriel(total.blocs, 'bloc'),
    pluriel(total.semaines, 'semaine'),
    pluriel(total.jours, 'jour'),
    pluriel(total.seriesFaites, 'série faite', 'séries faites'),
  ];
  // v23 (absents du résumé d'une copie de secours plus ancienne)
  if (total.seancesLibres > 0) morceaux.push(pluriel(total.seancesLibres, 'séance libre', 'séances libres'));
  if (total.joursDePas > 0) morceaux.push(`${pluriel(total.joursDePas, 'jour')} de pas`);
  return morceaux.join(', ');
}

/** Ce que contient l'app, en nombres (sans relire les trajectoires). */
async function compterTout() {
  const [blocs, seancesLibres, pas] = await Promise.all([lireBlocs(), lireSeancesLibres(), lirePas()]);
  return compter(blocs, { seancesLibres, pas });
}

const contientQuelqueChose = (total) => total.blocs + total.seancesLibres + total.joursDePas > 0;

function nomDeFichier() {
  const maintenant = new Date();
  const deuxChiffres = (n) => String(n).padStart(2, '0');
  const date = `${maintenant.getFullYear()}-${deuxChiffres(maintenant.getMonth() + 1)}-${deuxChiffres(maintenant.getDate())}`;
  const heure = `${deuxChiffres(maintenant.getHours())}h${deuxChiffres(maintenant.getMinutes())}`;
  return `fa4it-sauvegarde-${date}-${heure}.json`;
}

function texteProtection(persistant) {
  if (persistant === true) return 'activée';
  if (persistant === false) return 'pas encore accordée';
  return 'non disponible sur ce navigateur';
}

/** Nombre de jours depuis la dernière sauvegarde (Infinity si jamais). */
function joursDepuis(dateIso) {
  return dateIso ? (Date.now() - new Date(dateIso).getTime()) / 86400000 : Infinity;
}

/** Prévient les autres écrans que les données ont changé (app.js réaffiche l'écran). */
function signalerChangement() {
  window.dispatchEvent(new Event('donnees-modifiees'));
}

/**
 * Version de l'app installée sur cet appareil, lue dans le nom du cache du
 * service worker (« fa4it-v3 » → « v3 »). null si l'app n'est pas en cache.
 */
async function versionInstallee() {
  if (!('caches' in window)) return null;
  const versions = (await caches.keys())
    .map((nom) => nom.match(/^fa4it-v(\d+)$/))
    .filter(Boolean)
    .map((trouve) => Number(trouve[1]));
  return versions.length > 0 ? `v${Math.max(...versions)}` : null;
}

/* --------------------------------------------------------------------------
   Rappel de sauvegarde (affiché en haut de l'onglet Séance)
   -------------------------------------------------------------------------- */

/** Carte de rappel si des séances sont enregistrées et qu'aucun export n'a été fait depuis 7 jours. */
export async function carteRappelSauvegarde() {
  const total = await compterTout();
  if (total.seriesFaites + total.seancesLibres === 0) return '';
  const derniere = await lireReglage('derniereSauvegarde');
  const jours = joursDepuis(derniere);
  if (jours <= JOURS_AVANT_RAPPEL) return '';
  const titre = derniere
    ? `Dernière sauvegarde il y a ${pluriel(Math.floor(jours), 'jour')}`
    : 'Aucune sauvegarde pour l’instant';
  return `
    <section class="alerte carte-rappel">
      <p><strong>${titre}</strong><br>Exportez vos données : c’est la seule protection si l’iPhone est réinitialisé ou si l’app est supprimée.</p>
      <a class="bouton bouton-petit" href="#/sauvegarde">Sauvegarder</a>
    </section>
  `;
}

/* --------------------------------------------------------------------------
   L'écran
   -------------------------------------------------------------------------- */

function carteCopieDeSecours(copie) {
  if (!copie) return '';
  return `
    <section class="carte">
      <h2>Copie de secours</h2>
      <p>Copie automatique du ${formaterDateHeure(copie.date)}, faite avant ${copie.raison} : ${resumeDonnees(copie.total)}.</p>
      <p class="texte-secondaire">L’app garde une copie juste avant chaque import ou effacement. Elle vous protège d’une fausse manœuvre, pas de la perte de l’iPhone : pour cela, seul l’export compte.</p>
      <button class="bouton bouton-secondaire bouton-large" type="button" data-action="restaurer-copie">Revenir à cette copie</button>
      <button class="bouton bouton-secondaire bouton-large" type="button" data-action="supprimer-copie">Supprimer la copie</button>
    </section>
  `;
}

export async function ecranSauvegarde() {
  const total = await compterTout();
  const derniere = await lireReglage('derniereSauvegarde');
  const copie = await lireResumeCopie();
  const stockage = await etatStockage();
  const version = await versionInstallee();

  // Le fichier d'export se prépare juste après l'affichage
  fichierPret = null;
  setTimeout(preparerExport, 300);

  const rappel = contientQuelqueChose(total) && joursDepuis(derniere) > JOURS_AVANT_RAPPEL;

  return `
    <section class="carte carte-large">
      <h2>Vos données</h2>
      <p>${resumeDonnees(total)}</p>
      <p class="${rappel ? 'alerte' : 'texte-secondaire'}">
        Dernière sauvegarde : ${derniere ? formaterDateHeure(derniere) : 'jamais'}
      </p>
    </section>

    <h2 class="titre-section">Vos réglages</h2>
    ${await carteJours({ note: 'Sert à dater les séances des prochains imports\u00a0; les séances déjà datées ne bougent pas.' })}
    ${await carteReglagesSeance()}
    ${await carteReglageSheets()}

    <h2 class="titre-section">Vos sauvegardes</h2>
    <section class="carte">
      <h2>Exporter</h2>
      <p class="texte-secondaire">Crée un fichier .json avec toutes vos données. Sur iPhone, choisissez « Enregistrer dans Fichiers », puis iCloud Drive › FA 4 IT : le fichier est alors aussi à l’abri hors de l’iPhone.</p>
      <button class="bouton bouton-large" type="button" data-action="exporter">Exporter mes données</button>
    </section>

    <section class="carte">
      <h2>Importer</h2>
      <p class="texte-secondaire">Remplace toutes les données de l’app par celles d’un fichier de sauvegarde (par exemple sur un nouvel iPhone). Une copie de secours des données actuelles est gardée.</p>
      <button class="bouton bouton-secondaire bouton-large" type="button" data-action="choisir-fichier">Importer un fichier…</button>
      <input id="fichier-import" type="file" accept=".json,application/json" data-changement="importer" hidden>
    </section>

    ${carteCopieDeSecours(copie)}

    <section class="carte">
      <h2>Application</h2>
      <p>Version installée : <strong>${version ?? 'inconnue'}</strong></p>
      <p class="texte-secondaire">Les mises à jour s’installent toutes seules quand vous ouvrez l’app avec du réseau, puis s’appliquent à l’ouverture suivante. Elles ne touchent jamais à vos données.</p>
    </section>

    <section class="carte">
      <h2>Stockage sur cet appareil</h2>
      <p>Protection contre l’effacement automatique : <strong>${texteProtection(stockage.persistant)}</strong></p>
      <p>Espace utilisé : ${formaterTaille(stockage.utilise)}</p>
      <p class="texte-secondaire">iOS accorde plus volontiers cette protection quand l’app est installée sur l’écran d’accueil. Elle ne remplace jamais l’export.</p>
    </section>

    <section class="carte">
      <h2>Tout effacer</h2>
      <p class="texte-secondaire">Supprime toutes les données de l’app. Une copie de secours est gardée jusqu’au prochain import ou effacement.</p>
      <button class="bouton bouton-alerte bouton-large" type="button" data-action="tout-effacer">Tout effacer</button>
    </section>
  `;
}

/* --------------------------------------------------------------------------
   Export
   -------------------------------------------------------------------------- */

async function noterSauvegarde() {
  await ecrireReglage('derniereSauvegarde', new Date().toISOString());
  afficherMessage('Sauvegarde exportée');
  signalerChangement();
}

/** Téléchargement classique (utilisé sur Mac). */
export function telecharger(fichier) {
  const adresse = URL.createObjectURL(fichier);
  const lien = document.createElement('a');
  lien.href = adresse;
  lien.download = fichier.name;
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 10000);
}

async function exporter() {
  const fichier = fichierPret ?? await (preparation ?? preparerExport());

  // Sur un écran tactile (iPhone), on ouvre la feuille de partage d'iOS.
  const ecranTactile = window.matchMedia('(pointer: coarse)').matches;
  if (ecranTactile && navigator.canShare?.({ files: [fichier] })) {
    try {
      await navigator.share({ files: [fichier], title: 'Sauvegarde FA 4 IT' });
      await noterSauvegarde();
      return;
    } catch (erreur) {
      if (erreur.name === 'AbortError') return;   // feuille de partage fermée sans rien choisir
      // Autre problème : on se rabat sur le téléchargement classique ci-dessous.
    }
  }

  telecharger(fichier);
  await noterSauvegarde();
}

/* --------------------------------------------------------------------------
   Import, copie de secours et effacement
   -------------------------------------------------------------------------- */

/** Remplace toutes les données, après confirmation s'il y a déjà des données. */
async function remplacerAvecConfirmation(donnees, origine, raisonCopie) {
  const actuel = await compterTout();
  const nouveau = compter(donnees.blocs, donnees);

  if (contientQuelqueChose(actuel)) {
    // Fichier d'avant la v23 : il ne dit rien des séances libres ni des pas, on garde donc ceux de l'app
    const gardes = donnees.seancesLibres === null && actuel.seancesLibres + actuel.joursDePas > 0
      ? 'Ce fichier date d’avant les séances libres et les pas : ceux de l’app sont gardés.\n\n'
      : '';
    const accord = await confirmer({
      titre: 'Remplacer vos données ?',
      texte: `Vos données actuelles (${resumeDonnees(actuel)}) seront remplacées par ${origine} (${resumeDonnees(nouveau)}).\n\n${gardes}`
        + 'Une copie de secours des données actuelles sera gardée (écran Sauvegarde).',
      valider: 'Remplacer',
      alerte: true,
    });
    if (!accord) return;
  }

  await garderCopieDeSecours(raisonCopie);
  await remplacerTout(donnees);
  afficherMessage('Données chargées');
  signalerChangement();
}

function choisirFichier() {
  document.getElementById('fichier-import').click();
}

async function importer(champ) {
  const fichier = champ.files?.[0];
  champ.value = '';   // permet de choisir à nouveau le même fichier plus tard
  if (!fichier) return;

  const sauvegarde = lireSauvegarde(await fichier.text());
  const date = sauvegarde.exporteLe ? `, exporté le ${formaterDateHeure(sauvegarde.exporteLe)}` : '';
  await remplacerAvecConfirmation(sauvegarde, `le fichier « ${fichier.name} »${date}`, `l’import du fichier « ${fichier.name} »`);
}

async function restaurerCopie() {
  const copie = await lireResumeCopie();
  if (!copie) return;
  const actuel = await compterTout();
  const accord = await confirmer({
    titre: 'Revenir à la copie ?',
    texte: `Elle date du ${formaterDateHeure(copie.date)} (${resumeDonnees(copie.total)}).\n\n`
      + `Les données actuelles (${resumeDonnees(actuel)}) deviendront la nouvelle copie de secours : vous pourrez y revenir.`,
    valider: 'Revenir à la copie',
  });
  if (!accord) return;
  await restaurerCopieDeSecours(`le retour à la copie du ${formaterDateHeure(copie.date)}`);
  afficherMessage('Copie restaurée');
  signalerChangement();
}

async function supprimerCopie() {
  if (!(await confirmer({ titre: 'Supprimer la copie de secours ?', texte: 'Vos données actuelles ne changent pas.', valider: 'Supprimer', alerte: true }))) return;
  await supprimerCopieDeSecours();
  afficherMessage('Copie supprimée');
  signalerChangement();
}

async function toutEffacer() {
  const total = await compterTout();
  if (!contientQuelqueChose(total)) {
    afficherMessage('Il n’y a rien à effacer');
    return;
  }
  if (!(await confirmer({ titre: 'Tout effacer ?', texte: `Cela effacera ${resumeDonnees(total)}.`, valider: 'Effacer', alerte: true }))) return;
  if (!(await confirmer({ titre: 'Dernière vérification', texte: 'Avez-vous exporté vos données ? Effacer quand même ?', valider: 'Effacer', alerte: true }))) return;

  await garderCopieDeSecours('l’effacement des données');
  await remplacerTout({ blocs: [], seancesLibres: [], pas: [] });
  afficherMessage('Données effacées');
  signalerChangement();
}

/* --------------------------------------------------------------------------
   Ce que app.js branche sur les boutons (data-action) et les champs (data-changement)
   -------------------------------------------------------------------------- */

export const boutonsSauvegarde = {
  'exporter': exporter,
  'choisir-fichier': choisirFichier,
  'restaurer-copie': restaurerCopie,
  'supprimer-copie': supprimerCopie,
  'tout-effacer': toutEffacer,
  ...boutonsSheets,   // Google Sheets du coach : tester, envoyer une séance ou un bloc
};

export const changementsSauvegarde = {
  'importer': importer,
  ...changementsSheets,   // adresse et code du script Google
};
