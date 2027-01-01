// FA 4 IT — js/sheets.js
// Renvoi des résultats dans le Google Sheets du coach.
//
// L'app envoie, pour chaque ligne du coach réalisée :
//   - RPE RESSENTI : le RPE de la dernière série faite ;
//   - MVBT         : la moyenne des vitesses moyennes des séries faites ;
//   - POIDS        : la charge réalisée (celle de la dernière série faite).
// Elle ne connaît la case de chaque ligne que si le bloc a été importé (ou
// réimporté) depuis le CSV du coach avec la version 5 ou plus.
//
// L'écriture dans le classeur est faite par un petit script Google Apps Script
// (apps-script/fa4it-sheets.gs) publié avec le compte Google de l'athlète. L'app lui
// parle avec l'adresse et le code secret réglés dans la liaison (écran #/sheets).
//
// v20 (partage avec les co-coachés) : le script ne contient plus l'identifiant d'un
// classeur ; l'app le lui envoie, tiré du lien du classeur collé dans la liaison.
// Avec un script version 2, l'app peut aussi LIRE un onglet : « Mettre à jour depuis
// le Sheets » (écran #/mise-a-jour), sans passer par un fichier CSV.

import { lireBloc, lireBlocs, modifierBloc, lireReglage, ecrireReglage } from './db.js';
import { echapper, afficherMessage, confirmer, prevenir, pluriel, formaterDateHeure } from './ui.js';
import { importerTableau } from './import-coach.js';

const CLE_ADRESSE = 'sheetsAdresse';
const CLE_CODE = 'sheetsCode';
const CLE_CLASSEUR = 'sheetsClasseur';   // lien du classeur (v20)
const CLE_TEST = 'sheetsTest';           // dernier test réussi : { date, classeur, onglets, version }

function aUneValeur(valeur) {
  return valeur !== null && valeur !== undefined;
}

function signalerChangement() {
  window.dispatchEvent(new CustomEvent('donnees-modifiees', { detail: { cible: null } }));
}

/* ==========================================================================
   1. Réglages : adresse du script et code secret
   ========================================================================== */

/** Vrai pour une adresse de script publié (…/exec), ou une adresse locale de test. */
function adresseValide(adresse) {
  try {
    const url = new URL(adresse);
    if (['localhost', '127.0.0.1'].includes(url.hostname)) return true;
    return url.protocol === 'https:' && url.hostname === 'script.google.com' && /^\/macros\/s\/[^/]+\/exec$/.test(url.pathname);
  } catch {
    return false;
  }
}

/**
 * Identifiant du classeur tiré de son lien
 * (« https://docs.google.com/spreadsheets/d/1AbC…/edit?usp=sharing » → « 1AbC… »),
 * ou l'identifiant lui-même s'il a été collé seul. Chaîne vide sinon.
 */
export function idClasseur(lien) {
  const texte = String(lien ?? '').trim();
  const m = texte.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{25,}$/.test(texte) ? texte : '';
}

/**
 * Adresse complète à appeler (avec le code secret, le classeur et les paramètres
 * demandés), ou null si le réglage n'est pas fait.
 */
async function adresseComplete(parametres = {}) {
  const adresse = (await lireReglage(CLE_ADRESSE)) ?? '';
  const code = (await lireReglage(CLE_CODE)) ?? '';
  if (!adresseValide(adresse) || code.length < 12) return null;
  const url = new URL(adresse);
  url.searchParams.set('cle', code);
  const classeur = idClasseur(await lireReglage(CLE_CLASSEUR));
  if (classeur) url.searchParams.set('classeur', classeur);
  for (const [nom, valeur] of Object.entries(parametres)) url.searchParams.set(nom, valeur);
  return url.toString();
}

export async function sheetsRegle() {
  return (await adresseComplete()) !== null;
}

/* ==========================================================================
   2. Ce qu'on envoie : une ligne du coach = un exercice de l'app
   ========================================================================== */

/**
 * Valeurs à écrire pour un exercice, d'après ses séries faites :
 * { rpe, vitesse, charge } (null si inconnue), ou null si aucune série n'est faite.
 */
export function resultatsExercice(exercice) {
  const faites = exercice.series.filter((serie) => serie.faite);
  if (faites.length === 0) return null;
  const derniere = (champ) => [...faites].reverse().find((serie) => aUneValeur(serie[champ]))?.[champ] ?? null;
  const vitesses = faites.map((serie) => serie.vitesse).filter(aUneValeur);
  const moyenne = vitesses.length > 0
    ? Math.round((vitesses.reduce((somme, v) => somme + v, 0) / vitesses.length) * 100) / 100
    : null;
  return { rpe: derniere('rpe'), vitesse: moyenne, charge: derniere('charge') };
}

/**
 * Lignes à envoyer pour un jour (numéros de ligne et de colonne à partir de 1, comme
 * dans Google Sheets), et noms des exercices faits mais sans case connue.
 */
export function lignesDuJour(jour) {
  const lignes = [];
  const sansCase = [];
  for (const exercice of jour.exercices) {
    const resultats = resultatsExercice(exercice);
    if (!resultats) continue;
    const origine = exercice.origine;
    if (!origine) {
      sansCase.push(exercice.nom);
      continue;
    }
    const valeurs = ['rpe', 'vitesse', 'charge']
      .filter((champ) => aUneValeur(resultats[champ]) && aUneValeur(origine.colonnes?.[champ]))
      .map((champ) => ({ colonne: origine.colonnes[champ] + 1, valeur: resultats[champ] }));
    if (valeurs.length === 0) continue;
    lignes.push({
      ligne: origine.ligne + 1,
      controle: (origine.controle ?? []).map((c) => ({ colonne: c.colonne + 1, texte: c.texte })),
      valeurs,
      jour: jour.id,
      exercice: exercice.nom,
    });
  }
  return { lignes, sansCase };
}

/* ==========================================================================
   3. Appels au script Google
   ========================================================================== */

async function appeler(options = {}, parametres = {}) {
  const adresse = await adresseComplete(parametres);
  if (!adresse) {
    throw new Error('La liaison avec le Google Sheets n’est pas encore réglée : Sauvegarde › Google Sheets du coach.');
  }
  if (navigator.onLine === false) {
    throw new Error('Pas de réseau : réessayez une fois connectée.');
  }
  let reponse;
  try {
    reponse = await fetch(adresse, { redirect: 'follow', cache: 'no-store', ...options });
  } catch {
    throw new Error('Impossible de joindre le script Google. Vérifiez le réseau, l’adresse, et que le déploiement est ouvert à « Tout le monde ».');
  }
  let donnees;
  try {
    donnees = await reponse.json();
  } catch {
    throw new Error('Le script n’a pas répondu comme prévu. Vérifiez l’adresse (elle se termine par /exec) et que le déploiement est ouvert à « Tout le monde ».');
  }
  if (!donnees?.ok) throw new Error(donnees?.erreur || 'Le script a refusé la demande.');
  return donnees;
}

/**
 * Envoie les résultats des jours demandés. Les jours entièrement acceptés sont
 * marqués « envoyés ». Renvoie le texte du compte rendu.
 */
async function envoyerJours(idBloc, idsJours) {
  const bloc = await lireBloc(idBloc);
  if (!bloc) throw new Error('Ce bloc n’existe plus.');
  if (!bloc.source) throw new Error('Ce bloc n’a pas été importé du Google Sheets du coach : il n’a pas de cases où écrire.');

  const lignes = [];
  const sansCase = [];
  for (const semaine of bloc.semaines) {
    for (const jour of semaine.jours) {
      if (!idsJours.includes(jour.id)) continue;
      const resultat = lignesDuJour(jour);
      lignes.push(...resultat.lignes);
      sansCase.push(...resultat.sansCase.map((nom) => `S${semaine.numero}, ${jour.nom}, ${nom}`));
    }
  }

  if (lignes.length === 0) {
    const texte = ['Rien à envoyer : aucune série faite sur une ligne du coach.'];
    if (sansCase.length > 0) texte.push('', `Exercices sans case dans le Sheets : ${sansCase.join(' ; ')}. Réimportez le CSV du coach pour les relier.`);
    return texte.join('\n');
  }

  const reponse = await appeler({
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // évite la vérification « CORS » que Google refuse
    body: JSON.stringify({
      classeur: idClasseur(await lireReglage(CLE_CLASSEUR)) || undefined,
      onglet: bloc.source,
      lignes: lignes.map(({ ligne, controle, valeurs }) => ({ ligne, controle, valeurs })),
    }),
  });

  // Jours marqués « envoyés » : ceux dont aucune ligne n'a été refusée
  const refusees = reponse.refusees ?? [];
  const lignesRefusees = new Set(refusees.map((r) => r.ligne));
  const joursRefuses = new Set(lignes.filter((l) => lignesRefusees.has(l.ligne)).map((l) => l.jour));
  const joursAcceptes = [...new Set(lignes.map((l) => l.jour))].filter((id) => !joursRefuses.has(id));
  const maintenant = new Date().toISOString();
  if (joursAcceptes.length > 0) {
    await modifierBloc(idBloc, (b) => {
      for (const semaine of b.semaines) {
        for (const jour of semaine.jours) {
          if (joursAcceptes.includes(jour.id)) jour.envoiSheets = maintenant;
        }
      }
    });
  }

  const texte = [`Envoyé dans l’onglet « ${bloc.source} » : ${pluriel(reponse.ecrites ?? 0, 'case remplie', 'cases remplies')}.`];
  if (refusees.length > 0) {
    texte.push('', `⚠︎ ${pluriel(refusees.length, 'case refusée', 'cases refusées')} :`);
    for (const r of refusees.slice(0, 10)) {
      const nom = lignes.find((l) => l.ligne === r.ligne)?.exercice;
      texte.push(`• ligne ${r.ligne}${nom ? ` (${nom})` : ''} : ${r.raison}`);
    }
    if (refusees.length > 10) texte.push(`• … et ${refusees.length - 10} autres`);
  }
  if (sansCase.length > 0) {
    texte.push('', `Exercices sans case dans le Sheets (réimportez le CSV du coach pour les relier) : ${sansCase.join(' ; ')}.`);
  }
  return texte.join('\n');
}

/* ==========================================================================
   4. Les écrans : liaison (#/sheets), mise à jour du programme (#/mise-a-jour),
      et la carte de l'écran Sauvegarde
   ========================================================================== */

const GUIDE = 'liaison.html';   // le mode d'emploi à ouvrir sur un ordinateur (à la racine du site)

/** Où en est la liaison : { regle, test, ancienScript, texte, alerte }. */
async function etatLiaison() {
  const adresse = (await lireReglage(CLE_ADRESSE)) ?? '';
  const code = (await lireReglage(CLE_CODE)) ?? '';
  const lien = (await lireReglage(CLE_CLASSEUR)) ?? '';
  const test = await lireReglage(CLE_TEST);
  const regle = adresseValide(adresse) && code.length >= 12;
  let texte;
  let probleme = false;
  if (!adresse && !code && !lien) texte = 'Pas encore réglée. Trois étapes, une seule fois.';
  else if (lien && !idClasseur(lien)) { probleme = true; texte = 'Lien du classeur non reconnu : dans Google Sheets, Partager › Copier le lien.'; }
  else if (adresse && !adresseValide(adresse)) { probleme = true; texte = 'Adresse du script non reconnue : elle commence par https://script.google.com/macros/s/ et se termine par /exec.'; }
  else if (code && code.length < 12) { probleme = true; texte = 'Le code doit faire au moins 12 caractères (celui donné par « installer »).'; }
  else if (!regle) texte = 'Pas encore réglée : il manque l’adresse du script ou le code.';
  else if (test) texte = `✓ Liée au classeur « ${echapper(test.classeur)} »${test.onglets ? `, ${pluriel(test.onglets.length, 'onglet')}` : ''} (test du ${formaterDateHeure(test.date)}).`;
  else texte = 'Réglée, pas encore testée.';
  const ancienScript = Boolean(test) && !(test.version >= 2);
  return { regle, test, ancienScript, texte, alerte: probleme || texte.startsWith('Pas encore') };
}

/** Vrai si la liaison a été testée avec un script qui sait lire les onglets (version 2). */
export async function lectureSheetsPossible() {
  const etat = await etatLiaison();
  return etat.regle && Boolean(etat.test) && !etat.ancienScript;
}

/** Carte de l'écran Sauvegarde (et de la bienvenue) : l'état de la liaison et le bouton pour la régler. */
export async function carteReglageSheets({ titre = 'Google Sheets du coach' } = {}) {
  const etat = await etatLiaison();
  return `
    <section class="carte">
      <h2>${titre}</h2>
      <p class="${etat.alerte ? 'alerte' : 'etat-liaison'}">${etat.texte}</p>
      <a class="bouton bouton-secondaire bouton-large" href="#/sheets">Régler la liaison</a>
    </section>
  `;
}

const etape = (lettre, texte) => `
  <li class="etape-guide"><span class="numero-etape" aria-hidden="true">${lettre}</span><span>${texte}</span></li>`;

const champ = (id, etiquette, cle, valeur, attributs) => `
  <div class="groupe">
    <label class="etiquette" for="${id}">${etiquette}</label>
    <input id="${id}" class="champ" ${attributs} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" value="${echapper(valeur)}" data-changement="regler-sheets" data-reglage="${cle}">
  </div>`;

async function ecranSheets() {
  const etat = await etatLiaison();
  const adresse = (await lireReglage(CLE_ADRESSE)) ?? '';
  const code = (await lireReglage(CLE_CODE)) ?? '';
  const lien = (await lireReglage(CLE_CLASSEUR)) ?? '';
  const colonnes = etat.test
    ? `<p class="texte-secondaire">Vos résultats iront dans vos colonnes : RPE ressenti, MVBT et poids, ou seulement le poids si le classeur n’a que cette colonne.</p>`
    : '<p class="texte-secondaire">Le test lit le nom du classeur et ses onglets. Rien n’est écrit.</p>';
  const ancien = etat.ancienScript
    ? '<p class="alerte">Votre script date d’avant la v20 : il renvoie vos résultats, mais ne sait pas lire le programme. Pour « Mettre à jour depuis le Sheets », remplacez son code : le guide sur l’ordinateur l’explique (« Vous aviez déjà le script »).</p>'
    : '';
  return {
    titre: 'Google Sheets',
    html: `
      <p class="${etat.alerte ? 'alerte' : 'etat-liaison'}">${etat.texte}</p>
      ${ancien}

      <section class="carte">
        <h2>1. Votre classeur</h2>
        <p>Dans l’app Google Sheets, ouvrez le classeur du coach, puis Partager › Copier le lien.</p>
        ${champ('sheets-classeur', 'Lien du classeur', CLE_CLASSEUR, lien, 'type="url" inputmode="url" placeholder="https://docs.google.com/spreadsheets/d/…"')}
      </section>

      <section class="carte">
        <h2>2. Le script, sur un ordinateur</h2>
        <p>Un petit programme Google à votre nom : il lit votre programme et écrit vos résultats dans vos colonnes, rien d’autre. Personne d’autre que vous n’y a accès.</p>
        <button class="bouton bouton-secondaire bouton-large" type="button" data-action="partager-guide">Envoyer ce guide à mon ordinateur</button>
        <ol class="liste-etapes">
          ${etape('a', `Sur l’ordinateur, ouvrez le guide (<strong>deepwr.github.io/fa4it/${GUIDE}</strong>) : il donne le code du script, prêt à copier.`)}
          ${etape('b', 'Sur <strong>script.google.com</strong>, avec le compte Google qui peut modifier votre classeur : Nouveau projet, collez le code, Enregistrer.')}
          ${etape('c', 'Choisissez <strong>installer</strong>, puis <strong>▷ Exécuter</strong>, et autorisez. Google affiche « Google n’a pas validé cette application » : Paramètres avancés › Accéder à FA 4 IT. C’est normal, le script est à vous. Le journal affiche votre code.')}
          ${etape('d', '<strong>Déployer › Nouveau déploiement › Application Web</strong>. Exécuter en tant que : moi. Qui a accès : tout le monde. Copiez l’adresse (elle finit par /exec) et le code, et envoyez-les à votre iPhone (Notes, mail, AirDrop).')}
        </ol>
      </section>

      <section class="carte">
        <h2>3. Dans l’app</h2>
        ${champ('sheets-adresse', 'Adresse du script', CLE_ADRESSE, adresse, 'type="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec"')}
        ${champ('sheets-code', 'Code', CLE_CODE, code, 'type="text" placeholder="Donné par « installer »"')}
        ${colonnes}
      </section>
    `,
    actions: `
      <a class="bouton bouton-secondaire bouton-retour" href="#/sauvegarde">Sauvegarde</a>
      <button class="bouton" type="button" data-action="tester-sheets">Tester la liaison</button>
    `,
  };
}

let dernierRafraichissement = 0;

/** Relit la liste des onglets en arrière-plan (au plus une fois par minute) ; redessine si elle a changé. */
async function rafraichirOnglets() {
  if (Date.now() - dernierRafraichissement < 60000 || navigator.onLine === false) return;
  dernierRafraichissement = Date.now();
  try {
    const avant = await lireReglage(CLE_TEST);
    const reponse = await appeler({ method: 'GET' });
    await ecrireReglage(CLE_TEST, { date: new Date().toISOString(), classeur: reponse.classeur, onglets: reponse.onglets ?? [], version: reponse.version ?? 1 });
    if (JSON.stringify(avant?.onglets ?? []) !== JSON.stringify(reponse.onglets ?? []) && location.hash === '#/mise-a-jour') signalerChangement();
  } catch {
    /* pas de réseau, ou réglage à revoir : la liste gardée suffit */
  }
}

async function ecranMiseAJour() {
  const etat = await etatLiaison();
  const csv = `
    <button class="bouton bouton-secondaire bouton-large" type="button" data-action="choisir-csv-coach">Ou importer un fichier CSV</button>
    <input id="fichier-coach" type="file" accept=".csv,text/csv,text/comma-separated-values,text/plain" data-changement="importer-csv-coach" hidden>`;
  const retour = '<a class="bouton bouton-secondaire bouton-retour" href="#/programme">Programme</a>';
  if (!etat.regle || !etat.test) {
    return {
      titre: 'Mettre à jour',
      html: `<section class="carte"><h2>Liaison pas encore réglée</h2><p class="texte-secondaire">Pour mettre le programme à jour depuis le Google Sheets, réglez d’abord la liaison.</p><a class="bouton bouton-large" href="#/sheets">Régler la liaison</a></section>${csv}`,
      actions: retour,
    };
  }
  if (etat.ancienScript) {
    return {
      titre: 'Mettre à jour',
      html: `<section class="carte"><h2>Script à remplacer</h2><p class="texte-secondaire">Votre script date d’avant la v20 : il renvoie vos résultats, mais ne sait pas lire le programme. Remplacez son code (le guide sur l’ordinateur l’explique : « Vous aviez déjà le script »), puis testez à nouveau la liaison.</p><a class="bouton bouton-large" href="#/sheets">Ouvrir la liaison</a></section>${csv}`,
      actions: retour,
    };
  }
  setTimeout(rafraichirOnglets, 0);
  const blocs = await lireBlocs();
  const sources = new Set(blocs.map((b) => b.source).filter(Boolean));
  const onglets = etat.test.onglets ?? [];
  const recents = blocs.filter((b) => b.source && onglets.includes(b.source));
  const choisi = recents.at(-1)?.source ?? onglets.at(-1);
  const lignes = onglets.map((nom, i) => `
    <label class="ligne-onglet">
      <input type="radio" name="onglet-sheets" value="${echapper(nom)}"${nom === choisi ? ' checked' : ''}>
      <span class="ligne-onglet-nom">${echapper(nom)}</span>
      ${sources.has(nom) ? '<span class="ligne-onglet-note">déjà importé</span>' : ''}
    </label>`).join('');
  return {
    titre: 'Mettre à jour',
    html: `
      <section class="carte">
        <h2>Depuis le Google Sheets</h2>
        <p class="texte-secondaire">Choisissez l’onglet du bloc dans « ${echapper(etat.test.classeur)} ».</p>
        <fieldset class="liste-onglets"><legend class="visuellement-cache">Onglets du classeur</legend>${lignes || '<p>Aucun onglet.</p>'}</fieldset>
      </section>
      <p class="texte-secondaire">L’app montre d’abord ce qui change, semaine par semaine. Les jours déjà commencés ne sont jamais modifiés.</p>
      ${csv}
    `,
    actions: `${retour}<button class="bouton" type="button" data-action="maj-depuis-sheets">Voir les changements</button>`,
  };
}

export const ecransSheets = {
  sheets: { onglet: 'sauvegarde', afficher: ecranSheets },
  'mise-a-jour': { onglet: 'programme', afficher: ecranMiseAJour },
};

/* ==========================================================================
   5. Les actions
   ========================================================================== */

async function reglerSheets(champ) {
  await ecrireReglage(champ.dataset.reglage, champ.value.trim());
  await ecrireReglage(CLE_TEST, null);   // réglage changé : à retester
  afficherMessage('Enregistré ✓');
  signalerChangement();
}

async function testerSheets() {
  const lien = (await lireReglage(CLE_CLASSEUR)) ?? '';
  if (lien && !idClasseur(lien)) throw new Error('Lien du classeur non reconnu. Dans Google Sheets : Partager › Copier le lien, puis collez-le ici.');
  const reponse = await appeler({ method: 'GET' });
  await ecrireReglage(CLE_TEST, { date: new Date().toISOString(), classeur: reponse.classeur, onglets: reponse.onglets ?? [], version: reponse.version ?? 1 });
  afficherMessage(`Liée à « ${reponse.classeur} » ✓`);
  signalerChangement();
}

/** « Envoyer ce guide à mon ordinateur » : feuille de partage d'iOS (AirDrop, mail, Notes…). */
async function partagerGuide() {
  const adresse = new URL(GUIDE, location.href).href;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'FA 4 IT : liaison avec le Google Sheets', text: 'Le guide pour installer le script FA 4 IT, à ouvrir sur un ordinateur :', url: adresse });
      return;
    } catch (erreur) {
      if (erreur?.name === 'AbortError') return;   // partage annulé
    }
  }
  try {
    await navigator.clipboard.writeText(adresse);
    afficherMessage('Lien du guide copié');
  } catch {
    await prevenir('Ouvrez sur votre ordinateur', adresse);
  }
}

/** « Voir les changements » : lit l'onglet choisi dans le Sheets, puis le même aperçu qu'un import CSV. */
async function majDepuisSheets() {
  const choix = document.querySelector('input[name="onglet-sheets"]:checked');
  if (!choix) throw new Error('Choisissez d’abord un onglet.');
  const reponse = await appeler({ method: 'GET' }, { action: 'lire', onglet: choix.value });
  if (!Array.isArray(reponse.valeurs)) {
    throw new Error('Votre script ne sait pas encore lire les onglets : remplacez son code (le guide sur l’ordinateur l’explique : « Vous aviez déjà le script »).');
  }
  await importerTableau(reponse.valeurs, reponse.onglet ?? choix.value, { origine: 'le Sheets' });
}

async function envoyerSeance(bouton) {
  await prevenir('Google Sheets', await envoyerJours(bouton.dataset.bloc, [bouton.dataset.jour]));
  signalerChangement();
}

async function envoyerBloc(bouton) {
  const bloc = await lireBloc(bouton.dataset.bloc);
  // Les séances reprises du Sheets (v21) y sont déjà : elles ne repartent qu'avec « Renvoyer » sur la séance.
  const jours = bloc.semaines.flatMap((semaine) => semaine.jours)
    .filter((jour) => !(jour.repriseSheets && !jour.envoiSheets))
    .filter((jour) => jour.exercices.some((exercice) => exercice.series.some((serie) => serie.faite)));
  if (jours.length === 0) {
    afficherMessage('Aucune séance faite dans ce bloc');
    return;
  }
  if (!(await confirmer({
    titre: 'Envoyer au Google Sheets ?',
    texte: `Les résultats de ${pluriel(jours.length, 'séance')} iront dans l’onglet « ${bloc.source} ».\n\nLes cases déjà remplies dans les colonnes de l’athlète seront mises à jour.`,
    valider: 'Envoyer',
  }))) return;
  await prevenir('Google Sheets', await envoyerJours(bloc.id, jours.map((jour) => jour.id)));
  signalerChangement();
}

/**
 * Après « Terminer » : propose d'envoyer la séance, si le lien est réglé et que la
 * séance a des résultats sur des lignes du coach. N'interrompt jamais la fin de séance.
 */
export async function proposerEnvoiApresSeance(idBloc, idJour) {
  if (!(await sheetsRegle())) return;
  const bloc = await lireBloc(idBloc);
  const jour = bloc?.source ? bloc.semaines.flatMap((s) => s.jours).find((j) => j.id === idJour) : null;
  if (!jour || lignesDuJour(jour).lignes.length === 0) return;
  if (!(await confirmer({ titre: 'Envoyer au coach ?', texte: 'Les résultats de cette séance iront dans le Google Sheets du coach.', valider: 'Envoyer' }))) return;
  try {
    await prevenir('Google Sheets', await envoyerJours(idBloc, [idJour]));
  } catch (erreur) {
    await prevenir('Pas envoyé', `${erreur.message}\n\nVous pourrez réessayer depuis la séance (« Envoyer au Sheets »).`);
  }
}

export const boutonsSheets = {
  'tester-sheets': testerSheets,
  'partager-guide': partagerGuide,
  'maj-depuis-sheets': majDepuisSheets,
  'envoyer-seance-sheets': envoyerSeance,
  'envoyer-bloc-sheets': envoyerBloc,
};

export const changementsSheets = {
  'regler-sheets': reglerSheets,
};