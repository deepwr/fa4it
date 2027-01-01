// FA 4 IT — js/import-coach.js
// Import (et mise à jour) du programme du coach depuis un fichier CSV exporté
// de Google Sheets (un onglet = un bloc). Sur le Mac : ouvrir l'onglet, puis
// Fichier > Télécharger > Valeurs séparées par des virgules (.csv). Sur l'iPhone :
// lien d'export de l'onglet ouvert dans Safari (voir le guide de l'étape).
//
// Ce que l'import comprend :
// - les semaines placées côte à côte (« SEMAINE 1- 16/11 », « TAPER - 16/12 »…) ;
// - les jours empilés, chacun commençant par une ligne d'en-tête « EXERCICE… » ;
// - les colonnes repérées par leur titre : EXERCICE, VARIATIONS, SETS, REPS,
//   INTENSITÉ, REPOS, INDICATIONS (les autres colonnes sont ignorées) ;
// - une ligne sans nom d'exercice continue l'exercice du dessus.
//
// Règles de mise à jour (le coach remplit les semaines au fur et à mesure) :
// - chaque semaine est reconnue par sa date (« SEMAINE 2- 23/11 »), pas par sa place :
//   une colonne supprimée ou insérée par le coach ne décale rien ;
// - les semaines et jours nouveaux sont ajoutés ;
// - les jours pas encore commencés sont remplacés par la version du fichier ;
// - les jours déjà commencés ou faits ne sont JAMAIS modifiés ;
// - avant de toucher aux données, l'app montre ce qui va changer et demande confirmation.
//
// v21 : ce que l'athlète a déjà noté dans le Sheets (colonnes RPE RESSENTI, MVBT, POIDS)
// est repris : le jour (pas encore commencé dans l'app) devient « fait ». Une ligne du
// Sheets = un exercice de l'app : POIDS sur chaque série, RPE sur la dernière série,
// MVBT sur chaque série (pas sur les paliers d'échauffement), comme pour le renvoi.
// Un texte (« Facile », « 200kg x2 /190kg x1 ») est gardé en note sur l'exercice.
// Un onglet sans date de semaine (« SEMAINE 1 ») : l'app demande la date du J1 de la semaine 1.

import { lireBlocs, lireBloc, enregistrerBloc, modifierBloc, garderCopieDeSecours, lireReglage } from './db.js';
import { nouvelId, nouveauBloc, nouvelleSerie, devinerMouvement, estFormatCompetition, aujourdhui } from './modele.js';
import { formaterNombre, pluriel, afficherMessage, confirmer, demanderDate, prevenir } from './ui.js';

// Jours d'entraînement (v20 : réglables, dans Sauvegarde › Vos réglages) :
// le 1er jour coché est le J1 du programme, le 2e le J2, etc.
// (0 = lundi, 1 = mardi, 2 = mercredi, 3 = jeudi, 4 = vendredi, 5 = samedi, 6 = dimanche)
// Un jour du programme au-delà des jours cochés n'a pas de date automatique.
// Par défaut (ancien réglage) : lundi, mardi, jeudi, samedi.
export const JOURS_PAR_DEFAUT = [0, 1, 3, 5];
export const CLE_JOURS = 'joursEntrainement';

/** Les jours d'entraînement réglés (liste triée de 0 à 6). */
export async function joursEntrainement() {
  const jours = await lireReglage(CLE_JOURS);
  return Array.isArray(jours) ? [...jours].sort((a, b) => a - b) : JOURS_PAR_DEFAUT;
}

/* ==========================================================================
   1. Lire le fichier CSV (texte → tableau de lignes et de cellules)
   Gère les cellules entre guillemets, qui peuvent contenir des virgules
   (« 72,5 ») ou des guillemets doublés (« 3-6"" » pour 3-6").
   ========================================================================== */

export function lireCsv(texte) {
  const lignes = [];
  let ligne = [];
  let cellule = '';
  let entreGuillemets = false;
  const t = texte.replace(/^﻿/, '');   // retire une éventuelle marque invisible en début de fichier

  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (entreGuillemets) {
      if (c === '"' && t[i + 1] === '"') {
        cellule += '"';
        i += 1;
      } else if (c === '"') {
        entreGuillemets = false;
      } else {
        cellule += c;
      }
    } else if (c === '"') {
      entreGuillemets = true;
    } else if (c === ',') {
      ligne.push(cellule);
      cellule = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i += 1;
      ligne.push(cellule);
      lignes.push(ligne);
      ligne = [];
      cellule = '';
    } else {
      cellule += c;
    }
  }
  if (cellule !== '' || ligne.length > 0) {
    ligne.push(cellule);
    lignes.push(ligne);
  }
  return lignes;
}

/* ==========================================================================
   2. Petits outils de texte et de dates
   ========================================================================== */

/** « Intensité  » → « INTENSITE » (sans accents, majuscules, espaces nettoyés). */
function simplifier(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

/** « TRICEPS POULIE HAUTE » → « Triceps poulie haute ». */
function joli(texte) {
  const propre = String(texte ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  return propre.charAt(0).toUpperCase() + propre.slice(1);
}

function dateIso(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Lundi de la semaine indiquée dans un titre comme « SEMAINE 2- 23/11 ».
 * L'année n'est pas écrite : on prend celle qui donne la date la plus proche d'aujourd'hui.
 */
function lundiDepuisTitre(titre) {
  const trouve = String(titre).match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
  if (!trouve) return null;
  const jour = Number(trouve[1]);
  const mois = Number(trouve[2]) - 1;
  const maintenant = Date.now();
  const annee = new Date().getFullYear();
  const candidates = [annee - 1, annee, annee + 1].map((a) => new Date(Date.UTC(a, mois, jour, 12)));
  const date = candidates.sort((a, b) => Math.abs(a - maintenant) - Math.abs(b - maintenant))[0];
  const decalage = (date.getUTCDay() + 6) % 7;   // 0 = lundi
  date.setUTCDate(date.getUTCDate() - decalage);
  return date;
}

function ajouterJours(date, nombre) {
  const copie = new Date(date);
  copie.setUTCDate(copie.getUTCDate() + nombre);
  return copie;
}

/* ==========================================================================
   3. Comprendre une ligne d'exercice
   ========================================================================== */

const NOMBRE = '(\\d+(?:\\.\\d+)?)';

/** Charge max d'une série dégressive : arrondie au 0,25 kg INFÉRIEUR (c'est un maximum). */
function arrondirAuQuartInferieur(charge) {
  return Math.floor(charge * 4) / 4;
}

/**
 * Lit la colonne INTENSITÉ. Renvoie { rpe, charge, consigne } ou { probleme }.
 *   « @6 max=95kg », « @6/7max =72,5kg » → RPE 6 ou 7 (le plus haut), charge max
 *   « @6[130/140]kg »                      → RPE 6, charge max 140 (la plus haute)
 *   « 125kg »                              → charge max 125, sans RPE
 *   « @6 »                                 → RPE 6, sans charge
 *   « @7 min=75 »                          → RPE 7, charge minimum 75 kg (consigne, v20)
 *   « RIR=2 »                              → RPE 8 (RPE = 10 − RIR)
 *   « -17% »                               → charge max = 17 % de moins que la ligne du dessus
 */
export function lireIntensite(texte, chargeDuDessus = null) {
  const brut = String(texte ?? '').trim();
  if (brut === '') return { rpe: null, charge: null };
  const s = brut.toLowerCase().replace(/\s+/g, '').replace(/,/g, '.');
  let m;

  if ((m = s.match(new RegExp(`^rir=?${NOMBRE}$`)))) {
    return { rpe: Math.max(1, 10 - Number(m[1])), charge: null };
  }
  if ((m = s.match(new RegExp(`^-${NOMBRE}%$`)))) {
    const pourcent = Number(m[1]);
    if (chargeDuDessus === null) {
      return { rpe: null, charge: null, consigne: `−${formaterNombre(pourcent)} % de la série du dessus` };
    }
    return {
      rpe: null,
      charge: arrondirAuQuartInferieur(chargeDuDessus * (1 - pourcent / 100)),
      consigne: `−${formaterNombre(pourcent)} % de ${formaterNombre(chargeDuDessus)} kg`,
    };
  }
  if ((m = s.match(new RegExp(`^${NOMBRE}kg$`)))) {
    return { rpe: null, charge: Number(m[1]) };
  }
  if ((m = s.match(new RegExp(`^@${NOMBRE}(?:/${NOMBRE})?(.*)$`)))) {
    const rpe = Math.max(Number(m[1]), m[2] ? Number(m[2]) : 0);
    if (rpe < 1 || rpe > 10) return { probleme: `RPE impossible : « ${brut} »` };
    const reste = m[3];
    if (reste === '') return { rpe, charge: null };
    let r;
    if ((r = reste.match(new RegExp(`^max=?${NOMBRE}(?:kg)?$`)))) {
      return { rpe, charge: Number(r[1]) };
    }
    if ((r = reste.match(new RegExp(`^min=?${NOMBRE}(?:kg)?$`)))) {
      return { rpe, charge: null, consigne: `Charge minimum : ${formaterNombre(Number(r[1]))} kg` };
    }
    if ((r = reste.match(new RegExp(`^\\[${NOMBRE}/${NOMBRE}\\](?:kg)?$`)))) {
      const a = Number(r[1]);
      const b = Number(r[2]);
      return { rpe, charge: Math.max(a, b), consigne: `Charge ${formaterNombre(a)} à ${formaterNombre(b)} kg` };
    }
  }
  return { probleme: `intensité non comprise : « ${brut} »` };
}

/** « 4 » → { valeur: 4 } ; « 12/15 » → { valeur: 12, consigne: 'Rép. 12 à 15' }. */
function lireRepetitions(texte) {
  const brut = String(texte ?? '').trim();
  // « 15M » (fentes marchées sur 15 m) : une distance, pas des répétitions (v21)
  const distance = brut.match(/^(\d+(?:[.,]\d+)?)\s*m$/i);
  if (distance) return { valeur: null, consigne: `Distance : ${distance[1].replace('.', ',')} m` };
  const m = brut.match(/^(\d+)(?:\s*[/\-à]\s*(\d+))?$/);
  if (!m) return { valeur: null, probleme: `répétitions non comprises : « ${brut} »` };
  return { valeur: Number(m[1]), consigne: m[2] ? `Rép. ${m[1]} à ${m[2]}` : '' };
}

/** « 7 », « 6,5 », « 0.45 », « 80kg » → nombre (virgule ou point) ; sinon null. */
function nombreDe(texte) {
  return Number(String(texte).replace(',', '.'));
}

/**
 * Ce que l'athlète a déjà noté sur une ligne (v21), d'après ses cases
 * { charge?, rpe?, vitesse? } (textes non vides) :
 * { charge, rpe, vitesse, note }, ou null si ses cases sont vides.
 * - POIDS : un nombre (« 125 », « 62,5 », « 80kg ») → charge ; un texte avec une seule
 *   charge en kg (« 80kg *3series ») → cette charge, et le texte en note ; sinon note seule
 *   (« Facile », « 30/30 », « 200kg x2 /190kg x1 »).
 * - RPE RESSENTI : un nombre de 1 à 10 (arrondi au 0,5), sinon note.
 * - MVBT : une vitesse en m/s (2 décimales), sinon note.
 */
export function lireRealise(cases) {
  const notes = [];
  const realise = { charge: null, rpe: null, vitesse: null };
  if (cases.charge) {
    const texte = cases.charge;
    const seule = texte.match(/^(\d+(?:[.,]\d+)?)\s*(?:kg)?$/i);
    const enKg = [...texte.matchAll(/(\d+(?:[.,]\d+)?)\s*kg/gi)];
    const valable = (v) => v > 0 && v < 1000;
    if (seule && valable(nombreDe(seule[1]))) {
      realise.charge = nombreDe(seule[1]);
    } else {
      if (enKg.length === 1 && valable(nombreDe(enKg[0][1]))) realise.charge = nombreDe(enKg[0][1]);
      notes.push(texte);
    }
  }
  if (cases.rpe) {
    const m = cases.rpe.match(/^@?\s*(\d+(?:[.,]\d+)?)$/);
    const valeur = m ? nombreDe(m[1]) : null;
    if (valeur !== null && valeur >= 1 && valeur <= 10) realise.rpe = Math.round(valeur * 2) / 2;
    else notes.push(`RPE : ${cases.rpe}`);
  }
  if (cases.vitesse) {
    const m = cases.vitesse.match(/^(\d+(?:[.,]\d+)?)\s*(?:m\/s)?$/i);
    const valeur = m ? nombreDe(m[1]) : null;
    if (valeur !== null && valeur > 0 && valeur < 3) realise.vitesse = Math.round(valeur * 100) / 100;
    else notes.push(`MVBT : ${cases.vitesse}`);
  }
  if (!cases.charge && !cases.rpe && !cases.vitesse) return null;
  return { ...realise, note: notes.join(' · ') };
}

/* ==========================================================================
   4. Comprendre tout l'onglet
   ========================================================================== */

/**
 * Transforme le tableau du CSV en programme :
 * { semaines: [{ numero, titre, lundi, jours: [{ creneau, nom, datePrevue, faitDansSheets, exercices }] }],
 *   sansDates, problemes }
 * Chaque exercice porte aussi « realise » : ce que l'athlète a déjà noté (ou null).
 * lundiS1 (date) : pour un onglet dont aucune semaine n'a de date, le « lundi » de la
 * semaine 1 (jour du J1 moins son décalage) ; les semaines suivantes ont lieu 7 jours après.
 */
export function lireProgrammeCoach(tableau, joursCoches = JOURS_PAR_DEFAUT, { lundiS1 = null } = {}) {
  const problemes = [];

  // Les lignes d'en-tête (« EXERCICE ») délimitent les jours ; leurs colonnes délimitent les semaines.
  const lignesEntete = [];
  const colonnesSemaines = new Set();
  tableau.forEach((ligne, numero) => {
    ligne.forEach((cellule, colonne) => {
      if (simplifier(cellule) === 'EXERCICE') {
        if (!lignesEntete.includes(numero)) lignesEntete.push(numero);
        colonnesSemaines.add(colonne);
      }
    });
  });
  const debuts = [...colonnesSemaines].sort((a, b) => a - b);

  const semaines = debuts.map((debut, position) => {
    const fin = debuts[position + 1] ?? Infinity;
    const lire = (l, c) => (c !== undefined && c >= debut && c < fin ? String(tableau[l]?.[c] ?? '').trim() : '');
    const premiereEntete = lignesEntete.find((l) => simplifier(tableau[l][debut]) === 'EXERCICE');

    // Titre de la semaine : première cellule utile au-dessus du premier en-tête
    let titre = '';
    for (let l = 0; l < premiereEntete && !titre; l += 1) {
      for (let c = debut; c < Math.min(fin, tableau[l].length) && !titre; c += 1) {
        const texte = String(tableau[l][c] ?? '').trim();
        const s = simplifier(texte);
        if (texte && !s.startsWith('NOTES') && !s.startsWith('JOUR')) titre = texte;
      }
    }
    const dateDansTitre = lundiDepuisTitre(titre);
    const lundi = dateDansTitre ?? (lundiS1 ? ajouterJours(lundiS1, 7 * position) : null);

    // Colonnes repérées par leur titre dans la ligne d'en-tête
    const colonnes = {};
    const entete = tableau[premiereEntete];
    for (let c = debut; c < Math.min(fin, entete.length); c += 1) {
      const nom = simplifier(entete[c]);
      if (nom && !(nom in colonnes)) colonnes[nom] = c;
    }

    // Colonnes de l'athlète (où l'app renverra les résultats) : titre dans la ligne
    // d'en-tête, ou juste en dessous (anciens onglets : « ATHLÈTES » puis « POIDS »).
    const colonnesAthlete = {};
    const sousEntete = tableau[premiereEntete + 1] ?? [];
    for (let c = debut; c < Math.min(fin, Math.max(entete.length, sousEntete.length)); c += 1) {
      for (const titre of [simplifier(entete[c]), simplifier(sousEntete[c])]) {
        if (/^RPE RESSENTI/.test(titre) && colonnesAthlete.rpe === undefined) colonnesAthlete.rpe = c;
        else if (/^(MVBT|VITESSE)/.test(titre) && colonnesAthlete.vitesse === undefined) colonnesAthlete.vitesse = c;
        else if (/^POIDS/.test(titre) && colonnesAthlete.charge === undefined) colonnesAthlete.charge = c;
      }
    }
    // Cases qui permettront au script de vérifier que la ligne n'a pas bougé
    const colonnesControle = ['EXERCICE', 'VARIATIONS', 'SETS', 'REPS', 'INTENSITE']
      .map((titre) => colonnes[titre])
      .filter((c) => c !== undefined);

    // Jours
    const jours = [];
    let jour = null;
    let exerciceCourant = '';
    let variationCourante = '';
    let chargeDuDessus = null;

    for (let l = premiereEntete; l < tableau.length; l += 1) {
      const premiere = simplifier(tableau[l][debut]);
      if (premiere === 'EXERCICE') {
        const creneau = lignesEntete.indexOf(l) + 1;
        const decalage = joursCoches[creneau - 1];
        jour = {
          creneau,
          datePrevue: lundi && decalage !== undefined ? dateIso(ajouterJours(lundi, decalage)) : null,
          exercices: [],
        };
        jours.push(jour);
        exerciceCourant = '';
        variationCourante = '';
        chargeDuDessus = null;
        continue;
      }
      if (!jour || premiere.startsWith('ECHAUFFEMENT') || premiere.startsWith('NOTES')) continue;

      const series = lire(l, colonnes.SETS);
      const repetitions = lire(l, colonnes.REPS);
      if (!series && !repetitions) continue;   // ligne vide ou cellule isolée

      const nom = lire(l, colonnes.EXERCICE);
      const variation = lire(l, colonnes.VARIATIONS);
      if (nom) {
        exerciceCourant = nom;
        variationCourante = variation;
        chargeDuDessus = null;
      } else if (variation) {
        variationCourante = variation;
      }
      if (!exerciceCourant) continue;

      const etiquette = `S${position + 1} J${jour.creneau}, ${joli(exerciceCourant)}`;
      const intensite = lireIntensite(lire(l, colonnes.INTENSITE), chargeDuDessus);
      if (intensite.probleme) problemes.push(`${etiquette} : ${intensite.probleme}`);
      const reps = lireRepetitions(repetitions);
      if (reps.probleme) problemes.push(`${etiquette} : ${reps.probleme}`);
      const nbSeries = /^\d+$/.test(series) ? Number(series) : null;
      if (nbSeries === null) problemes.push(`${etiquette} : séries non comprises : « ${series} »`);

      // « 3-6" » : dans le fichier du coach, " veut dire minutes → « 3-6 min »
      const repos = lire(l, colonnes.REPOS).replace(/^(\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?)\s*["″”]$/, '$1 min');
      const indications = lire(l, colonnes.INDICATIONS);
      const consignes = [
        reps.consigne,
        intensite.consigne,
        repos ? `Repos ${repos}` : '',
        indications ? `Indications : ${joli(indications)}` : '',
      ].filter(Boolean).join(' · ');

      const nomExercice = variationCourante ? `${joli(exerciceCourant)} – ${joli(variationCourante)}` : joli(exerciceCourant);
      const mouvement = devinerMouvement(exerciceCourant);
      // Ce que l'athlète a déjà noté sur cette ligne (une case sans lettre ni chiffre, comme « / », compte pour vide)
      const casesAthlete = {};
      for (const [cle, c] of Object.entries(colonnesAthlete)) {
        const texte = lire(l, c).replace(/\s*\n\s*/g, ' / ');
        if (/[\p{L}\p{N}]/u.test(texte)) casesAthlete[cle] = texte;
      }
      jour.exercices.push({
        id: nouvelId(),
        nom: nomExercice,
        mouvement,
        formatCompetition: estFormatCompetition(nomExercice, mouvement),
        consignes,
        prescription: {
          nbSeries,
          repetitions: reps.valeur,
          rpeCible: intensite.rpe ?? null,
          chargeMax: intensite.charge ?? null,
        },
        echauffement: [],
        // Case de cette ligne dans le Sheets (numéros à partir de 0), pour y renvoyer les résultats
        origine: Object.keys(colonnesAthlete).length > 0
          ? {
            ligne: l,
            colonnes: { ...colonnesAthlete },
            controle: colonnesControle.map((c) => ({ colonne: c, texte: String(tableau[l][c] ?? '').trim() })),
          }
          : null,
        series: [],
        realise: lireRealise(casesAthlete),
      });
      if (intensite.charge !== null && intensite.charge !== undefined) chargeDuDessus = intensite.charge;
    }

    // Jours sans exercice (ex. jour absent du taper) : ignorés.
    const joursUtiles = jours.filter((j) => j.exercices.length > 0);
    for (const j of joursUtiles) {
      const principaux = [...new Set(j.exercices.map((e) => e.mouvement).filter((m) => m !== 'autre'))]
        .map((m) => ({ squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' })[m]);
      j.nom = principaux.length > 0 ? `J${j.creneau} – ${principaux.join('/')}` : `J${j.creneau}`;
      j.faitDansSheets = j.exercices.some((e) => e.realise);
    }

    return { numero: position + 1, titre: joli(titre) || `Semaine ${position + 1}`, lundi, dateDansTitre: Boolean(dateDansTitre), jours: joursUtiles };
  }).filter((semaine) => semaine.jours.length > 0);

  // Deux semaines avec la même date : sans doute un titre recopié sans changer la date.
  const vues = new Map();
  for (const semaine of semaines) {
    if (!semaine.lundi) continue;
    const cle = dateIso(semaine.lundi);
    if (vues.has(cle)) {
      problemes.push(`S${vues.get(cle)} et S${semaine.numero} ont la même date dans le fichier (titres « ${semaines.find((s) => s.numero === vues.get(cle)).titre} » et « ${semaine.titre} ») : vérifiez avec le coach`);
    } else {
      vues.set(cle, semaine.numero);
    }
  }

  const sansDates = semaines.length > 0 && semaines.every((s) => !s.dateDansTitre);
  return { semaines, sansDates, lundiS1, problemes };
}

/* ==========================================================================
   5. Fusion avec un bloc existant (ou création)
   ========================================================================== */

/** « J3 – Squat/Bench » → 3 (le numéro de jour du programme du coach), sinon null. */
function numeroDeJour(nom) {
  const trouve = String(nom ?? '').match(/^J(\d+)(?!\d)/);
  return trouve ? Number(trouve[1]) : null;
}

/** Un jour est commencé dès qu'une série ou un palier d'échauffement a été coché ou rempli. */
function jourCommence(jour) {
  const remplie = (serie) => serie.faite || serie.charge !== null || serie.rpe !== null || serie.vitesse !== null;
  return Boolean(jour.dateRealisee) || jour.exercices.some((exercice) =>
    exercice.series.some(remplie) || (exercice.echauffement ?? []).length > 0);
}

/**
 * Jour gardé tel quel (inchangé ou déjà commencé) : on met seulement à jour la case
 * d'origine de chaque exercice dans le Sheets, en les associant par nom et dans l'ordre.
 * Rien d'autre ne change. Renvoie le nombre de cases mises à jour.
 */
function relierOrigines(existant, importe) {
  const libres = [...importe.exercices];
  let nombre = 0;
  for (const exercice of existant.exercices) {
    const position = libres.findIndex((e) => e.nom === exercice.nom);
    if (position === -1) continue;
    const [correspondant] = libres.splice(position, 1);
    if (JSON.stringify(exercice.origine ?? null) !== JSON.stringify(correspondant.origine ?? null)) {
      exercice.origine = correspondant.origine ?? null;
      nombre += 1;
    }
  }
  return nombre;
}

/** Vrai si deux jours ont le même programme (noms, dates, prescriptions, consignes), séries réalisées non comprises. */
function memeContenu(a, b) {
  const resume = (jour) => JSON.stringify([jour.nom, jour.datePrevue, jour.exercices.map((e) => [
    e.nom, e.mouvement, e.consignes ?? '',
    e.prescription.nbSeries, e.prescription.repetitions, e.prescription.rpeCible, e.prescription.chargeMax,
  ])]);
  return resume(a) === resume(b);
}

/**
 * Reprend dans un jour de l'app ce que l'athlète a déjà noté dans le Sheets (v21).
 * realises[i] correspond à jour.exercices[i]. Les lignes sans rien de noté restent à faire.
 * Renvoie vrai si le jour est devenu « fait ».
 */
function reprendreDuSheets(jour, realises, { lundi, maintenant }) {
  let repris = false;
  jour.exercices.forEach((exercice, i) => {
    const r = realises[i];
    if (!r) return;
    const voulues = Math.max(exercice.prescription.nbSeries ?? 0, exercice.series.length, 1);
    while (exercice.series.length < voulues) exercice.series.push(nouvelleSerie(exercice.prescription.repetitions));
    exercice.series.forEach((serie, n) => {
      if (r.charge !== null) serie.charge = r.charge;
      if (r.vitesse !== null) serie.vitesse = r.vitesse;
      if (r.rpe !== null && n === exercice.series.length - 1) serie.rpe = r.rpe;
      serie.faite = true;
    });
    if (r.note) exercice.noteSheets = r.note;
    repris = true;
  });
  if (repris) {
    jour.dateRealisee = jour.datePrevue ?? lundi ?? null;
    jour.repriseSheets = maintenant;
  }
  return repris;
}

/** « 2026-11-19 » → « 2026-11-16 » (le lundi de cette semaine). */
function lundiDe(dateTexte) {
  const date = new Date(`${dateTexte}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return dateIso(date);
}

/**
 * Lundi d'une semaine de l'app : d'après la date prévue de ses jours, sinon d'après
 * ses notes si elles finissent par une date de titre du coach (« Semaine 2- 23/11 »).
 */
function lundiDeSemaine(semaine) {
  const dates = semaine.jours.map((jour) => jour.datePrevue).filter(Boolean).sort();
  if (dates.length > 0) return lundiDe(dates[0]);
  const notes = String(semaine.notes ?? '');
  if (/\d{1,2}\s*\/\s*\d{1,2}\s*$/.test(notes)) {
    const lundi = lundiDepuisTitre(notes);
    return lundi ? dateIso(lundi) : null;
  }
  return null;
}

/** Vrai si la date figure exactement une fois dans la liste (une date en double n'est pas fiable). */
function unique(date, dates) {
  return Boolean(date) && dates.filter((d) => d === date).length === 1;
}

/**
 * Applique le programme importé au bloc et renvoie ce qui a changé.
 *
 * Chaque semaine du fichier retrouve sa semaine dans l'app :
 * 1. par sa DATE (le lundi tiré du titre « SEMAINE 2- 23/11 ») : si le coach
 *    supprime ou insère une colonne, rien ne se décale ;
 * 2. sinon par sa PLACE (1re, 2e…), sauf si la semaine de l'app à cette place
 *    correspond clairement à une autre date du fichier. Cela couvre un titre
 *    corrigé par le coach, ou une date recopiée par erreur d'une semaine à l'autre ;
 * 3. sinon, c'est une nouvelle semaine.
 * Dans une semaine, chaque jour retrouve le sien par son numéro (J1, J2…).
 */
export function fusionner(bloc, programme) {
  const lignes = [];
  const datesFichier = programme.semaines.map((s) => (s.lundi ? dateIso(s.lundi) : null));
  const dejaPrises = new Set();
  let origines = 0;   // cases du Sheets mises à jour sur des jours gardés tels quels
  const maintenant = new Date().toISOString();

  programme.semaines.forEach((importee, index) => {
    const lundi = datesFichier[index];
    const libres = bloc.semaines.filter((s) => !dejaPrises.has(s));
    const datesApp = bloc.semaines.map(lundiDeSemaine);
    const dateApp = (s) => datesApp[bloc.semaines.indexOf(s)];
    const fiable = (date) => unique(date, datesFichier) && unique(date, datesApp);

    let semaine = fiable(lundi) ? libres.find((s) => dateApp(s) === lundi) : undefined;
    if (!semaine) {
      const memePlace = libres.find((s) => s.numero === importee.numero);
      const autreDate = memePlace ? dateApp(memePlace) : null;
      if (memePlace && !(autreDate && autreDate !== lundi && fiable(autreDate))) semaine = memePlace;
    }

    const ligne = { semaine, lundi, nouvelle: false, ajoutes: [], misAJour: [], conserves: [], repris: [] };
    if (!semaine) {
      const numeros = bloc.semaines.map((s) => s.numero ?? 0);
      const numero = numeros.includes(importee.numero) ? Math.max(...numeros) + 1 : importee.numero;
      semaine = { id: nouvelId(), numero, notes: importee.titre, jours: [] };
      bloc.semaines.push(semaine);
      ligne.semaine = semaine;
      ligne.nouvelle = true;
    } else if (!semaine.notes) {
      semaine.notes = importee.titre;
    }
    dejaPrises.add(semaine);

    for (const jourImporte of importee.jours) {
      // « realise » sert seulement ici : il n'est pas gardé dans le bloc
      const realises = jourImporte.exercices.map((e) => e.realise ?? null);
      const exercices = jourImporte.exercices.map(({ realise, ...exercice }) => structuredClone(exercice));
      const nouveau = { id: nouvelId(), nom: jourImporte.nom, datePrevue: jourImporte.datePrevue, dateRealisee: null, exercices };
      const position = semaine.jours.findIndex((j) => numeroDeJour(j.nom) === jourImporte.creneau);
      const existant = semaine.jours[position];
      const court = `J${jourImporte.creneau}`;
      const reprendre = (jour) => jourImporte.faitDansSheets && reprendreDuSheets(jour, realises, { lundi, maintenant }) && ligne.repris.push(court);
      if (!existant) {
        semaine.jours.push(nouveau);
        ligne.ajoutes.push(court);
        reprendre(nouveau);
      } else if (memeContenu(existant, nouveau)) {
        // Programme inchangé : le jour reste tel quel (avec ce que vous y avez déjà saisi),
        // sauf s'il n'est pas commencé dans l'app et déjà noté dans le Sheets (v21).
        origines += relierOrigines(existant, nouveau);
        if (!jourCommence(existant)) reprendre(existant);
      } else if (jourCommence(existant)) {
        ligne.conserves.push(court);   // modifié par le coach mais déjà commencé : jamais touché
        origines += relierOrigines(existant, nouveau);
      } else {
        semaine.jours[position] = { ...nouveau, id: existant.id, notes: existant.notes ?? '' };   // v22 : vos notes restent
        ligne.misAJour.push(court);
        reprendre(semaine.jours[position]);
      }
    }
    // Jours rangés par numéro (J1, J2…) ; ceux sans numéro gardent leur place relative, à la fin.
    semaine.jours.sort((a, b) => (numeroDeJour(a.nom) ?? Infinity) - (numeroDeJour(b.nom) ?? Infinity));
    lignes.push(ligne);
  });

  // Les numéros des semaines existantes ne changent jamais ; une nouvelle semaine prend
  // sa place dans le fichier (1re, 2e…) si ce numéro est libre, sinon le suivant du bloc.
  bloc.semaines.sort((a, b) => (a.numero ?? 0) - (b.numero ?? 0));
  const debut = programme.lundiS1 ?? programme.semaines[0]?.lundi;
  if (!bloc.dateDebut && debut) bloc.dateDebut = dateIso(debut);

  const changements = lignes.reduce((total, l) => total + (l.nouvelle ? 1 : 0) + l.ajoutes.length + l.misAJour.length
    + l.repris.filter((j) => !l.ajoutes.includes(j) && !l.misAJour.includes(j)).length, 0);
  const repris = lignes.reduce((total, l) => total + l.repris.length, 0);
  return {
    changements,
    repris,
    origines,
    lignes: lignes.map((l) => ({ ...l, numero: l.semaine.numero })),
  };
}

/**
 * « Djelyssa - PREPA FRANCE - B2.csv » → « PREPA FRANCE - B2 » (nom de l'onglet).
 * Les ajouts des navigateurs quand le fichier existe déjà, comme « (1) » ou « -2 »,
 * sont retirés pour retrouver le même bloc.
 */
function nomOngletDepuisFichier(nomFichier) {
  const sansExtension = nomFichier
    .replace(/\.(csv|txt)$/i, '')
    .replace(/\s*\(\d+\)$/, '')
    .replace(/-\d+$/, '')
    .trim();
  const morceaux = sansExtension.split(' - ');
  return (morceaux.length > 1 ? morceaux.slice(1).join(' - ') : sansExtension).trim() || 'Programme du coach';
}

/** Une ligne par semaine concernée, ex. « • S2 (23/11) : mis à jour : J2 ; déjà commencé, non modifié : J1 ». */
function lignesRapport(rapport) {
  const textes = [];
  for (const l of rapport.lignes) {
    const nom = `S${l.numero}${l.lundi ? ` (${l.lundi.slice(8, 10)}/${l.lundi.slice(5, 7)})` : ''}`;
    const dejaFaits = l.repris.length > 0
      ? `${l.repris.length > 1 ? 'déjà faits' : 'déjà fait'}, repris du Sheets : ${l.repris.join(', ')}`
      : '';
    if (l.nouvelle) {
      textes.push(`• ${nom}, nouvelle semaine : ${pluriel(l.ajoutes.length, 'jour')}${dejaFaits ? ` ; ${dejaFaits}` : ''}`);
      continue;
    }
    const morceaux = [];
    if (l.ajoutes.length > 0) morceaux.push(`${l.ajoutes.length > 1 ? 'ajoutés' : 'ajouté'} : ${l.ajoutes.join(', ')}`);
    if (l.misAJour.length > 0) morceaux.push(`mis à jour : ${l.misAJour.join(', ')}`);
    if (l.conserves.length > 0) morceaux.push(`${l.conserves.length > 1 ? 'déjà commencés, non modifiés' : 'déjà commencé, non modifié'} : ${l.conserves.join(', ')}`);
    if (dejaFaits) morceaux.push(dejaFaits);
    if (morceaux.length > 0) textes.push(`• ${nom} : ${morceaux.join(' ; ')}`);
  }
  return textes;
}

function lignesProblemes(problemes) {
  if (problemes.length === 0) return [];
  return [
    '', `⚠︎ ${pluriel(problemes.length, 'ligne à vérifier', 'lignes à vérifier')} :`,
    ...problemes.slice(0, 12).map((p) => `• ${p}`),
    ...(problemes.length > 12 ? [`• … et ${problemes.length - 12} autres`] : []),
  ];
}

/* ==========================================================================
   6. Les actions (branchées par programmation.js)
   ========================================================================== */

// Bloc à mettre à jour quand le bouton est celui de l'écran d'un bloc (sinon null).
let blocVise = null;

function choisirCsvCoach(bouton) {
  blocVise = bouton.dataset.bloc ?? null;
  document.getElementById('fichier-coach').click();
}

async function importerCsvCoach(champ) {
  const fichier = champ.files?.[0];
  champ.value = '';   // permet de choisir à nouveau le même fichier plus tard
  if (!fichier) return;
  const idBloc = blocVise;
  await importerTableau(lireCsv(await fichier.text()), nomOngletDepuisFichier(fichier.name), { idBloc, origine: 'le CSV' });
}

/**
 * Importe (ou met à jour) un bloc depuis un onglet du programme du coach, déjà lu en
 * tableau (lignes de cellules) : depuis un fichier CSV, ou depuis le Sheets (v20).
 * Montre d'abord ce qui va changer et demande confirmation.
 * Renvoie le bloc créé ou mis à jour, ou null si rien n'a été fait.
 */
export async function importerTableau(tableau, nomOnglet, { idBloc = null, origine = 'le Sheets' } = {}) {
  const jours = await joursEntrainement();
  let programme = lireProgrammeCoach(tableau, jours);
  if (programme.semaines.length === 0) {
    throw new Error(`Aucune semaine trouvée dans « ${nomOnglet} ». Est-ce bien un onglet du programme du coach ?`);
  }

  const existant = idBloc
    ? await lireBloc(idBloc)
    : (await lireBlocs()).find((b) => b.source === nomOnglet || b.nom === nomOnglet);

  // Onglet sans aucune date de semaine (« SEMAINE 1 ») : la date du J1 de la semaine 1 est
  // demandée une fois, puis gardée comme début du bloc pour les mises à jour suivantes (v21).
  if (programme.sansDates) {
    let lundiS1 = existant?.dateDebut ?? null;
    if (!lundiS1) {
      const j1 = await demanderDate({
        titre: 'Début du bloc',
        texte: `L’onglet « ${nomOnglet} » ne donne pas la date des semaines. Quel jour a eu lieu (ou aura lieu) le J1 de la semaine 1 ? Les autres séances suivent vos jours d’entraînement, une semaine après l’autre.`,
        valeur: devinerJ1(programme, jours),
      });
      if (!j1) return null;
      lundiS1 = dateIso(ajouterJours(new Date(`${j1}T12:00:00Z`), -(jours[0] ?? 0)));
    }
    programme = lireProgrammeCoach(tableau, jours, { lundiS1: new Date(`${lundiS1}T12:00:00Z`) });
  }

  // 1. Essai à blanc sur une copie : on montre ce qui va changer AVANT de toucher aux données.
  const apercu = fusionner(existant ? structuredClone(existant) : { semaines: [] }, programme);
  const details = [...lignesRapport(apercu), ...lignesProblemes(programme.problemes)];

  if (existant && apercu.changements === 0) {
    // Programme inchangé : on met seulement à jour la position des lignes dans le Sheets
    // (utile pour y renvoyer les résultats), sans rien modifier d'autre.
    if (apercu.origines > 0) {
      await modifierBloc(existant.id, (b) => {
        if (!b.source) b.source = nomOnglet;
        fusionner(b, programme);
      });
    }
    await prevenir('Déjà à jour', [`Rien de nouveau dans « ${nomOnglet} » pour le bloc « ${existant.nom} ».`, ...(details.length > 0 ? ['', ...details] : [])].join('\n'));
    await allerApresImport(existant);
    return existant;
  }
  const reprise = apercu.repris > 0
    ? ['', 'Séances déjà notées dans le Sheets : reprises comme faites (charge sur chaque série, RPE sur la dernière, MVBT sur chaque série).']
    : [];
  const question = existant
    ? [`Bloc « ${existant.nom} ».`, '', ...details, ...reprise, '', 'Les séances déjà commencées ne sont jamais modifiées.']
    : [`Bloc « ${nomOnglet} ».`, '', ...details, ...reprise];
  const accord = await confirmer({
    titre: existant ? 'Mettre à jour ce bloc ?' : 'Créer ce bloc ?',
    texte: question.join('\n'),
    valider: existant ? 'Mettre à jour' : 'Créer',
  });
  if (!accord) return null;

  // 2. Application pour de vrai, après une copie de secours de toutes les données.
  await garderCopieDeSecours(origine === 'le CSV' ? `l’import du CSV « ${nomOnglet} »` : `l’import de l’onglet « ${nomOnglet} » du Sheets`);
  let bloc;
  if (existant) {
    await modifierBloc(existant.id, (b) => {
      if (!b.source) b.source = nomOnglet;
      return fusionner(b, programme);
    });
    bloc = existant;
  } else {
    bloc = nouveauBloc(nomOnglet);
    bloc.source = nomOnglet;
    bloc.objectif = /PEAK/i.test(nomOnglet) ? 'peaking' : 'autre';
    bloc.dateDebut = null;
    bloc.notes = 'Importé du Google Sheets du coach.';
    fusionner(bloc, programme);
    await enregistrerBloc(bloc);
  }

  afficherMessage(existant ? 'Bloc mis à jour' : 'Bloc créé');
  await allerApresImport(bloc);
  return bloc;
}

/**
 * Date proposée pour le J1 de la semaine 1 d'un onglet sans dates : la semaine en cours est
 * la dernière où l'athlète a noté quelque chose (ou la suivante si elle est complète).
 */
function devinerJ1(programme, jours) {
  const semaines = programme.semaines;
  const derniere = semaines.findLastIndex((s) => s.jours.some((j) => j.faitDansSheets));
  let enCours = 0;
  if (derniere >= 0) enCours = semaines[derniere].jours.every((j) => j.faitDansSheets) ? derniere + 1 : derniere;
  const aujourd = new Date(`${aujourdhui()}T12:00:00Z`);
  const lundi = ajouterJours(aujourd, -((aujourd.getUTCDay() + 6) % 7));
  return dateIso(ajouterJours(lundi, -7 * enCours + (jours[0] ?? 0)));
}

/** Après un import : l'écran du bloc, ou la suite de la bienvenue si on est en train de la faire. */
async function allerApresImport(bloc) {
  const adresse = (await lireReglage('bienvenue')) === 'en-cours' ? '#/bienvenue/3' : `#/bloc/${bloc.id}`;
  if (location.hash === adresse) {
    window.dispatchEvent(new CustomEvent('donnees-modifiees', { detail: { cible: null } }));
  } else {
    location.hash = adresse;
  }
}

export const boutonsImportCoach = {
  'choisir-csv-coach': choisirCsvCoach,
};

export const changementsImportCoach = {
  'importer-csv-coach': importerCsvCoach,
};