// FA 4 IT — js/bienvenue.js (v20)
// Premier lancement, pour une personne qui découvre l'app (par exemple un co-coaché) :
//   #/installer     : ouverte dans Safari, pas encore installée → comment l'ajouter à l'écran d'accueil ;
//   #/bienvenue/1   : ses jours d'entraînement (pour dater les séances) ;
//   #/bienvenue/2   : son programme (lier son Google Sheets, ou importer un CSV) ;
//   #/bienvenue/3   : ses sauvegardes, puis l'accueil.
// Elle ne s'affiche qu'une fois, et jamais si l'app contient déjà des données.
// Aussi ici : la carte « Jours d'entraînement », reprise dans Sauvegarde › Vos réglages.

import { lireReglage, ecrireReglage, lireBlocs, lireSeancesLibres, lirePas, demanderStockagePersistant } from './db.js';
import { CLE_JOURS, joursEntrainement } from './import-coach.js';
import { carteReglageSheets, lectureSheetsPossible } from './sheets.js';
import { afficherMessage } from './ui.js';

const CLE_BIENVENUE = 'bienvenue';                 // 'en-cours' puis 'faite'
const CLE_INSTALLER_VU = 'fa4it-installer-vu';     // écran « installer » déjà passé (dans Safari)
const NOMS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const COURTS = ['L', 'Ma', 'Me', 'J', 'V', 'S', 'D'];

function signalerChangement() {
  window.dispatchEvent(new CustomEvent('donnees-modifiees', { detail: { cible: null } }));
}

/**
 * Au lancement (adresse de départ) : l'écran de bienvenue à montrer, ou null.
 * Une app qui a déjà des données ne montre jamais la bienvenue.
 */
export async function adresseDeDepart() {
  if ((await lireReglage(CLE_BIENVENUE)) === 'faite') return null;
  if ((await lireBlocs()).length + (await lireSeancesLibres()).length + (await lirePas()).length > 0) {
    await ecrireReglage(CLE_BIENVENUE, 'faite');
    return null;
  }
  let installerVu = false;
  try { installerVu = localStorage.getItem(CLE_INSTALLER_VU) === 'oui'; } catch { /* sans importance */ }
  // navigator.standalone vaut false dans Safari sur iPhone (app pas installée), true une fois installée
  if (window.navigator.standalone === false && !installerVu) return '#/installer';
  return '#/bienvenue/1';
}

/* ==========================================================================
   Jours d'entraînement (bienvenue et Sauvegarde › Vos réglages)
   ========================================================================== */

/** Les 7 boutons L … D et la correspondance J1, J2… */
export async function carteJours({ titre = 'Jours d’entraînement', note = '' } = {}) {
  const coches = await joursEntrainement();
  const boutons = NOMS.map((nom, i) => `
    <button class="jour-semaine" type="button" aria-pressed="${coches.includes(i)}" aria-label="${nom}" data-action="basculer-jour" data-jour="${i}">${COURTS[i]}</button>`).join('');
  const lignes = coches.length > 0
    ? coches.map((c, rang) => `<li><strong>J${rang + 1}</strong><span>${NOMS[c]}</span></li>`).join('')
    : '<li class="texte-secondaire">Aucun jour coché : les séances ne seront pas datées.</li>';
  return `
    <section class="carte carte-jours">
      ${titre ? `<h2>${titre}</h2>` : ''}
      <div class="jours-semaine" role="group" aria-label="Jours d’entraînement">${boutons}</div>
      <ul class="jours-resume">${lignes}</ul>
      ${note ? `<p class="texte-secondaire">${note}</p>` : ''}
    </section>
  `;
}

async function basculerJour(bouton) {
  const jour = Number(bouton.dataset.jour);
  const coches = await joursEntrainement();
  const nouveaux = coches.includes(jour) ? coches.filter((j) => j !== jour) : [...coches, jour].sort((a, b) => a - b);
  await ecrireReglage(CLE_JOURS, nouveaux);
  signalerChangement();
}

/* ==========================================================================
   Les écrans
   ========================================================================== */

const points = (n) => `
  <div class="etape-bienvenue" aria-label="Étape ${n} sur 3">
    <span class="points-etapes" aria-hidden="true">${[1, 2, 3].map((i) => `<span class="point-etape${i === n ? ' point-actuel' : ''}${i < n ? ' point-fait' : ''}"></span>`).join('')}</span>
    <span>${n} sur 3</span>
  </div>`;

const LOGO = '<svg class="logo-bienvenue" width="40" height="40" viewBox="0 0 1000 1000" aria-hidden="true"><polygon fill="#FF91A4" points="20,696.5 340.7,696.5 716.3,320.9 716.3,0.2"></polygon><polygon fill="#89CFF0" points="716.3,432.8 980,432.8 980,696.5 716.3,696.5 716.3,999.8 452.6,999.8 452.6,696.5"></polygon></svg>';

const etape = (n, texte) => `<li class="etape-guide"><span class="numero-etape" aria-hidden="true">${n}</span><span>${texte}</span></li>`;

function ecranInstaller() {
  return {
    titre: 'Bienvenue dans FA 4 IT',
    html: `
      ${LOGO}
      <p class="intro-bienvenue">Votre carnet de force athlétique : le programme du coach, vos séances, vos e1RM et la vitesse de barre en vidéo. Vos données restent sur votre iPhone.</p>
      <section class="carte">
        <h2>Installez-la sur l’écran d’accueil</h2>
        <ol class="liste-etapes">
          ${etape(1, 'Touchez <strong>···</strong> à côté de l’adresse, puis <strong>Partager</strong>.')}
          ${etape(2, 'Descendez et touchez <strong>Sur l’écran d’accueil</strong>.')}
          ${etape(3, 'Laissez <strong>Ouvrir en tant qu’app web</strong> activé, puis <strong>Ajouter</strong>.')}
          ${etape(4, 'Ouvrez <strong>FA 4 IT</strong> depuis l’écran d’accueil.')}
        </ol>
      </section>
      <p class="encart-bleu">Installée, l’app marche sans réseau et garde vos données à part de Safari. Ce qui est saisi ici, dans Safari, ne la suivrait pas.</p>
    `,
    actions: '<button class="bouton bouton-secondaire" type="button" data-action="continuer-safari">Continuer dans Safari</button>',
  };
}

async function ecranBienvenue([etapeDemandee]) {
  const n = Math.min(3, Math.max(1, Number(etapeDemandee) || 1));
  if ((await lireReglage(CLE_BIENVENUE)) !== 'faite') await ecrireReglage(CLE_BIENVENUE, 'en-cours');

  if (n === 1) {
    return {
      titre: 'Vos jours d’entraînement',
      html: `
        ${points(1)}
        <p class="intro-bienvenue">Touchez les jours où vous vous entraînez. Le 1er jour coché est le J1 du programme du coach, le 2e le J2, et ainsi de suite. L’app s’en sert pour dater vos séances.</p>
        ${await carteJours({ titre: '' })}
        <p class="texte-secondaire">Un 5e ou 6e jour dans le programme ? Cochez autant de jours. Modifiable plus tard dans Sauvegarde › Vos réglages.</p>
      `,
      actions: '<a class="bouton" href="#/bienvenue/2">Continuer</a>',
    };
  }

  if (n === 2) {
    const lie = await lectureSheetsPossible();
    const carteSheets = lie
      ? `${await carteReglageSheets({ titre: 'Votre Google Sheets' })}
         <a class="bouton bouton-large" href="#/mise-a-jour">Choisir l’onglet du programme</a>`
      : `<section class="carte carte-conseillee">
          <div class="titre-avec-pastille"><h2>Lier mon Google Sheets</h2><span class="pastille-conseil">Conseillé</span></div>
          <p>Le programme se met à jour en un toucher et vos résultats repartent dans le classeur du coach.</p>
          <p class="texte-secondaire">Une seule fois, environ 10 min, plus simple sur un ordinateur.</p>
          <a class="bouton bouton-large" href="#/sheets">Régler la liaison</a>
        </section>`;
    return {
      titre: 'Votre programme',
      html: `
        ${points(2)}
        <p class="intro-bienvenue">Il vient du Google Sheets que le coach remplit pour vous.</p>
        ${carteSheets}
        <section class="carte">
          <h2>Importer un fichier CSV</h2>
          <p>Sur l’onglet du bloc : Fichier › Partager et exporter › Télécharger › CSV.</p>
          <p class="texte-secondaire">Rien ne repartira vers le coach.</p>
          <button class="bouton bouton-secondaire bouton-large" type="button" data-action="choisir-csv-coach">Choisir le fichier CSV</button>
          <input id="fichier-coach" type="file" accept=".csv,text/csv,text/comma-separated-values,text/plain" data-changement="importer-csv-coach" hidden>
        </section>
      `,
      actions: '<a class="bouton bouton-secondaire" href="#/bienvenue/3">Plus tard</a>',
    };
  }

  return {
    titre: 'Vos sauvegardes',
    html: `
      ${points(3)}
      <p class="intro-bienvenue">Vos données restent sur cet iPhone, nulle part ailleurs. Si l’app est supprimée ou l’iPhone changé, seul un export les sauve.</p>
      <section class="carte">
        <h2>Exportez chaque semaine</h2>
        <p>Sauvegarde › Exporter mes données › Enregistrer dans Fichiers › iCloud Drive.</p>
        <p class="texte-secondaire">L’app vous le rappelle après 7 jours sans export.</p>
      </section>
      <section class="carte">
        <h2>Protégez les données</h2>
        <p>Demande à iOS de ne jamais effacer les données de l’app, même quand l’iPhone manque de place.</p>
        <button class="bouton bouton-secondaire bouton-large" type="button" data-action="proteger-donnees">Activer la protection</button>
      </section>
    `,
    actions: '<button class="bouton" type="button" data-action="finir-bienvenue">C’est parti</button>',
  };
}

/* ==========================================================================
   Les actions
   ========================================================================== */

function continuerSafari() {
  try { localStorage.setItem(CLE_INSTALLER_VU, 'oui'); } catch { /* sans importance */ }
  location.hash = '#/bienvenue/1';
}

async function protegerDonnees() {
  const accordee = await demanderStockagePersistant();
  afficherMessage(accordee
    ? 'Protection activée ✓'
    : 'iOS ne l’a pas encore accordée : elle viendra plus volontiers une fois l’app installée sur l’écran d’accueil.');
}

async function finirBienvenue() {
  await ecrireReglage(CLE_BIENVENUE, 'faite');
  location.hash = '#/accueil';
}

export const ecransBienvenue = {
  installer: { onglet: 'bienvenue', afficher: ecranInstaller },
  bienvenue: { onglet: 'bienvenue', afficher: ecranBienvenue },
};

export const boutonsBienvenue = {
  'basculer-jour': basculerJour,
  'continuer-safari': continuerSafari,
  'proteger-donnees': protegerDonnees,
  'finir-bienvenue': finirBienvenue,
};
