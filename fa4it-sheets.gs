/**
 * FA 4 IT — liaison avec votre Google Sheets (Google Apps Script) — version 2 (app v20)
 *
 * Ce script n'est pas utilisé par l'app sur GitHub : chaque athlète en colle une copie
 * dans un projet Apps Script (script.google.com) créé avec SON compte Google, celui qui
 * peut modifier son classeur. Publié en « application Web », il :
 *   - donne le nom du classeur et de ses onglets (test de la liaison) ;
 *   - lit un onglet (pour mettre le programme à jour dans l'app, sans fichier CSV) ;
 *   - écrit les résultats envoyés par l'app.
 * Mode d'emploi pas à pas : https://deepwr.github.io/fa4it/liaison.html
 *
 * Ce qu'il écrit : seulement des nombres, seulement dans les colonnes de l'athlète
 * (RPE RESSENTI, MVBT, POIDS, ou ATHLÈTES / POIDS dans le modèle d'origine du coach),
 * seulement dans des cases vides ou qui contiennent déjà un nombre. Il ne touche
 * jamais à la programmation du coach, ni à ce que vous avez écrit en toutes lettres.
 *
 * Avant d'écrire sur une ligne, il vérifie qu'elle n'a pas bougé depuis l'import
 * (mêmes exercice, variante, séries, répétitions et intensité). Si le coach a inséré
 * ou modifié des lignes, il refuse et l'app vous demande de mettre le programme à jour.
 *
 * Le code secret n'est écrit nulle part dans ce fichier : la fonction « installer »
 * le crée et le garde dans les propriétés du script (Paramètres du projet).
 * IMPORTANT : le dépôt GitHub est public. N'y mettez jamais de code secret.
 */

const VERSION = 2;

// Ancienne façon (scripts d'avant la v20) : un code écrit ici. S'il est remplacé, il reste accepté.
const CODE_SECRET = 'A_REMPLACER';

// Titres des colonnes de l'athlète, les seules où le script a le droit d'écrire
// (selon les classeurs : « RPE RESSENTI », « MVBT », « POIDS », ou « ATHLÈTES » puis « POIDS »).
const COLONNES_AUTORISEES = /^(RPE RESSENTI|MVBT|VITESSE|POIDS|ATHLETES?)\b/;

// Titres des colonnes du coach : une case sous l'un d'eux n'est jamais modifiée.
const COLONNES_DU_COACH = /^(EXERCICES?|VARIATIONS?|SETS|REPS|INTENSITE|REPOS|INDICATIONS?)\b/;

/* --------------------------------------------------------------------------
   À lancer une fois depuis l'éditeur : choisir « installer », puis ▷ Exécuter
   -------------------------------------------------------------------------- */

/** Crée votre code (s'il n'existe pas encore) et demande l'autorisation d'accéder à vos classeurs. */
function installer() {
  const proprietes = PropertiesService.getScriptProperties();
  let code = proprietes.getProperty('CODE');
  if (!code) {
    code = nouveauCode();
    proprietes.setProperty('CODE', code);
  }
  // Cette ligne fait demander par Google l'accès à vos classeurs (au premier lancement).
  SpreadsheetApp.getActiveSpreadsheet();
  Logger.log('Votre code FA 4 IT : ' + code);
  Logger.log('Étape suivante : Déployer › Nouveau déploiement › Application Web ; exécuter en tant que : moi ; qui a accès : tout le monde.');
  return code;
}

/** Pour changer de code (si vous l'avez donné par erreur) : choisir « nouveauCodeSecret », puis ▷ Exécuter. */
function nouveauCodeSecret() {
  PropertiesService.getScriptProperties().setProperty('CODE', nouveauCode());
  return installer();
}

/** Seize caractères au hasard, en quatre groupes : « 3F2B-8C1E-90AD-77E4 ». */
function nouveauCode() {
  const brut = Utilities.getUuid().replace(/-/g, '').slice(0, 16).toUpperCase();
  return brut.match(/.{4}/g).join('-');
}

/* --------------------------------------------------------------------------
   Ce que l'app demande
   -------------------------------------------------------------------------- */

/**
 * Lecture. Paramètres : cle, classeur (identifiant tiré du lien), action, onglet.
 *   action absente ou « tester » → { ok, version, classeur, onglets }
 *   action « lire »              → { ok, version, onglet, valeurs } (cases telles qu'affichées)
 */
function doGet(e) {
  const droit = acces(e);
  if (!droit) return repondre({ ok: false, erreur: 'Code secret incorrect.' });
  const ouverture = ouvrirClasseur(droit, e.parameter.classeur);
  if (ouverture.erreur) return repondre({ ok: false, erreur: ouverture.erreur });
  const classeur = ouverture.classeur;

  const action = e.parameter.action || 'tester';
  if (action === 'tester') {
    return repondre({ ok: true, version: VERSION, classeur: classeur.getName(), onglets: classeur.getSheets().map((f) => f.getName()) });
  }
  if (action === 'lire') {
    const feuille = trouverOnglet(classeur, e.parameter.onglet || '');
    if (!feuille) return repondre({ ok: false, erreur: 'Onglet « ' + (e.parameter.onglet || '') + ' » introuvable dans le classeur.' });
    return repondre({ ok: true, version: VERSION, onglet: feuille.getName(), valeurs: feuille.getDataRange().getDisplayValues() });
  }
  return repondre({ ok: false, erreur: 'Demande inconnue : « ' + action + ' ».' });
}

/**
 * Écriture des résultats. Demande reçue (numéros de ligne et de colonne à partir de 1) :
 * { classeur, onglet, lignes: [{ ligne, controle: [{ colonne, texte }], valeurs: [{ colonne, valeur }] }] }
 */
function doPost(e) {
  const droit = acces(e);
  if (!droit) return repondre({ ok: false, erreur: 'Code secret incorrect.' });

  let demande;
  try {
    demande = JSON.parse(e.postData.contents);
  } catch (erreur) {
    return repondre({ ok: false, erreur: 'Demande illisible.' });
  }
  const ouverture = ouvrirClasseur(droit, demande.classeur || e.parameter.classeur);
  if (ouverture.erreur) return repondre({ ok: false, erreur: ouverture.erreur });

  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    const feuille = trouverOnglet(ouverture.classeur, demande.onglet);
    if (!feuille) return repondre({ ok: false, erreur: 'Onglet « ' + demande.onglet + ' » introuvable dans le classeur.' });

    const derniereLigne = Math.max(feuille.getLastRow(), 1);
    const colonnesLues = {};
    const lireColonne = (numero) => {
      if (!colonnesLues[numero]) {
        colonnesLues[numero] = feuille.getRange(1, numero, derniereLigne, 1).getDisplayValues().map((ligne) => ligne[0]);
      }
      return colonnesLues[numero];
    };

    let ecrites = 0;
    const refusees = [];

    for (const ligne of demande.lignes || []) {
      const n = ligne.ligne;
      if (!Number.isInteger(n) || n < 1 || n > derniereLigne) {
        refusees.push({ ligne: n, raison: 'ligne hors du tableau' });
        continue;
      }

      // 1. La ligne est-elle toujours celle qui a été importée ?
      const aChange = (ligne.controle || []).some((c) =>
        !Number.isInteger(c.colonne) || c.colonne < 1 || texteNet(lireColonne(c.colonne)[n - 1]) !== texteNet(c.texte));
      if (aChange) {
        refusees.push({ ligne: n, raison: 'la ligne a changé depuis l’import : mettez le programme à jour dans l’app' });
        continue;
      }

      // 2. Chaque valeur va dans une colonne de l'athlète, dans une case vide ou déjà chiffrée.
      for (const v of ligne.valeurs || []) {
        if (!Number.isInteger(v.colonne) || v.colonne < 1 || typeof v.valeur !== 'number' || !isFinite(v.valeur)) continue;
        const colonne = lireColonne(v.colonne);
        const titre = titreAuDessus(colonne, n);
        if (!COLONNES_AUTORISEES.test(titre)) {
          refusees.push({ ligne: n, raison: 'colonne « ' + (titre || '?') + ' » non autorisée' });
          continue;
        }
        const actuelle = colonne[n - 1];
        if (actuelle !== '' && !estNombre(actuelle)) {
          refusees.push({ ligne: n, raison: 'case déjà remplie avec du texte (« ' + actuelle + ' »)' });
          continue;
        }
        feuille.getRange(n, v.colonne).setValue(v.valeur);
        ecrites += 1;
      }
    }

    return repondre({ ok: true, version: VERSION, ecrites: ecrites, refusees: refusees });
  } finally {
    verrou.releaseLock();
  }
}

/* --------------------------------------------------------------------------
   Accès
   -------------------------------------------------------------------------- */

/**
 * Ce que le code donné par l'app permet : '*' (tous les classeurs que ce compte peut
 * modifier), l'identifiant d'UN classeur, ou null (code refusé).
 * Pour un script partagé par plusieurs athlètes, la propriété du script « ACCES »
 * peut contenir {"code de l'athlète": "identifiant de son classeur", …}.
 */
function acces(e) {
  const cle = e && e.parameter && e.parameter.cle;
  if (!cle) return null;
  const proprietes = PropertiesService.getScriptProperties();
  const table = proprietes.getProperty('ACCES');
  if (table) {
    try {
      const parCode = JSON.parse(table);
      if (parCode && typeof parCode[cle] === 'string') return parCode[cle];
    } catch (erreur) {
      /* propriété mal écrite : ignorée */
    }
  }
  const code = proprietes.getProperty('CODE');
  if (code && cle === code) return '*';
  if (CODE_SECRET !== 'A_REMPLACER' && CODE_SECRET.length >= 12 && cle === CODE_SECRET) return '*';
  return null;
}

/** Ouvre le classeur demandé : { classeur } ou { erreur }. */
function ouvrirClasseur(droit, demande) {
  const id = String(demande || (droit !== '*' ? droit : '')).trim();
  if (!id) return { erreur: 'Classeur manquant : collez le lien de votre classeur dans la liaison de l’app (Sauvegarde › Google Sheets du coach).' };
  if (droit !== '*' && id !== droit) return { erreur: 'Ce code ne donne pas accès à ce classeur.' };
  try {
    return { classeur: SpreadsheetApp.openById(id) };
  } catch (erreur) {
    return { erreur: 'Classeur introuvable : vérifiez son lien, et que ce compte Google peut le modifier.' };
  }
}

/* --------------------------------------------------------------------------
   Petits outils
   -------------------------------------------------------------------------- */

function repondre(objet) {
  return ContentService.createTextOutput(JSON.stringify(objet)).setMimeType(ContentService.MimeType.JSON);
}

/** L'onglet par son nom, en tolérant les espaces en trop et les majuscules (« PEAKING  »). */
function trouverOnglet(classeur, nom) {
  const exact = classeur.getSheetByName(String(nom));
  if (exact) return exact;
  const cherche = String(nom).trim().toLowerCase();
  return classeur.getSheets().find((f) => f.getName().trim().toLowerCase() === cherche) || null;
}

function texteNet(texte) {
  return String(texte == null ? '' : texte).replace(/\s+/g, ' ').trim();
}

function sansAccents(texte) {
  return texteNet(texte).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

function estNombre(texte) {
  return /^-?\d+([.,]\d+)?$/.test(String(texte).replace(/\s/g, ''));
}

/**
 * Titre de la colonne pour la ligne n, en remontant : le premier titre connu (de l'athlète
 * ou du coach). Les cases vides, les nombres et ce que l'athlète a écrit en toutes lettres
 * (« 30/30 », « 2*120/1*130 »…) sont sautés.
 */
function titreAuDessus(colonne, n) {
  for (let i = n - 2; i >= 0; i -= 1) {
    const valeur = sansAccents(colonne[i]);
    if (valeur === '' || estNombre(valeur)) continue;
    if (COLONNES_AUTORISEES.test(valeur) || COLONNES_DU_COACH.test(valeur)) return valeur;
  }
  return '';
}
