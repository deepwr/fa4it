// FA 4 IT — js/pas.js (v23)
// Les pas de chaque jour (#/pas), repris de l'app Santé de l'iPhone.
//
// Une web app n'a pas le droit de lire l'app Santé : Apple réserve cet accès aux apps de
// l'App Store. L'app Raccourcis, elle, y a droit. Le chemin est donc :
//   1. un raccourci (à créer une fois, le guide est en bas de l'écran) copie les pas des
//      30 derniers jours dans le presse-papiers ;
//   2. ici, « Coller les pas » lit ce texte et range un nombre par jour.
// Rien ne passe par Internet.
//
// Un import remplace le nombre des jours qu'il contient (celui d'aujourd'hui grandit jusqu'au
// soir) et ne touche pas aux autres. Un jour à 0 n'est pas enregistré : pour l'app Santé,
// « aucune donnée » et « aucun pas » donnent le même 0.

import { enregistrerPas, lirePas, lireReglage, ecrireReglage } from './db.js';
import { aujourdhui } from './modele.js';
import {
  afficherMessage, dateLocale, demander, echapper, formaterDateCourte, formaterDateHeure, formaterMilliers, pluriel, simplifier,
} from './ui.js';

const CLE_IMPORT = 'dernierImportPas';          // date et heure du dernier « Coller les pas »
const NOM_RACCOURCI = 'Pas FA4IT';              // le nom à donner au raccourci : le bouton « Lancer » l'appelle ainsi

function signalerChangement() {
  window.dispatchEvent(new CustomEvent('donnees-modifiees', { detail: { cible: null } }));
}

/* ==========================================================================
   1. Dates (textes « AAAA-MM-JJ »)
   ========================================================================== */

const deuxChiffres = (n) => String(n).padStart(2, '0');
const enIso = (date) => `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;

/** La date, « n » jours plus tard (ou plus tôt si n est négatif). */
export function decalerJours(dateIso, n) {
  const date = dateLocale(dateIso);
  date.setDate(date.getDate() + n);
  return enIso(date);
}

/* ==========================================================================
   2. Lire le texte copié par le raccourci
   Le raccourci écrit toutes les dates, une par ligne, puis tous les nombres, dans le même
   ordre. Les lignes « date ; nombre » (tableur, autre raccourci) sont comprises aussi.
   Les dates suivent la langue et la région de l'iPhone : « 27 nov. 2026 à 00:00 »,
   « 27/11/2026 00:00 », « Nov 27, 2026 at 12:00 AM », « 2026-11-27T00:00:00+01:00 »…
   ========================================================================== */

const MOIS = { jan: 1, fev: 2, feb: 2, mar: 3, avr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, aou: 8, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** « nov. », « Décembre », « Jul » → 11, 12, 7 ; null si ce n'est pas un mois. */
function numeroMois(mot) {
  const texte = simplifier(mot);
  if (texte.startsWith('juin')) return 6;   // « jui » ne suffit pas : juin ou juillet
  if (texte.startsWith('juil')) return 7;
  return MOIS[texte.slice(0, 3)] ?? null;
}

const JOUR_SEMAINE = /^(?:lun|mar|mer|jeu|ven|sam|dim|mon|tue|wed|thu|fri|sat|sun)[a-zé]*\.?,?\s+(?=\S)/i;
const HEURE = /^\s*(?:,|at|à|T)?\s*\d{1,2}\s?[:h]\s?\d{2}(?::\d{2}(?:[.,]\d+)?)?\s*(?:[ap]\.?m\.?)?\s*(?:Z|[+-]\d{2}:?\d{2})?/i;

/**
 * Lit une date au début d'une ligne : { annee, mois, jour, chiffres, reste }, ou null.
 * « chiffres » : écrite comme 27/11/2026. Le jour de la semaine n'est retiré qu'au second
 * essai, car « Mar » est mardi en français, mais March en anglais.
 */
const lireDebutDate = (ligne) => lireDate(ligne) ?? lireDate(ligne.replace(JOUR_SEMAINE, ''));

function lireDate(texte) {
  let trouve = texte.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (trouve) return { annee: +trouve[1], mois: +trouve[2], jour: +trouve[3], reste: texte.slice(trouve[0].length) };
  trouve = texte.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/);
  if (trouve) {
    const annee = +trouve[3] < 100 ? 2000 + +trouve[3] : +trouve[3];
    return { annee, mois: +trouve[2], jour: +trouve[1], chiffres: true, reste: texte.slice(trouve[0].length) };
  }
  trouve = texte.match(/^(\d{1,2})(?:er)?\s+(\p{L}+)\.?,?\s+(\d{4})/u);
  if (trouve && numeroMois(trouve[2])) return { annee: +trouve[3], mois: numeroMois(trouve[2]), jour: +trouve[1], reste: texte.slice(trouve[0].length) };
  trouve = texte.match(/^(\p{L}+)\.?\s+(\d{1,2}),?\s+(\d{4})/u);
  if (trouve && numeroMois(trouve[1])) return { annee: +trouve[3], mois: numeroMois(trouve[1]), jour: +trouve[2], reste: texte.slice(trouve[0].length) };
  return null;
}

/** Le nombre écrit dans « 12 345 », « 12.345 », « 12,345 pas » ou « 8000,4 », en texte et sans espaces ; null si ce n'en est pas un. */
function extraireNombre(texte) {
  return texte.match(/^(\d[\d\s.,'’]*)(?:pas|steps?|count)?$/i)?.[1].replace(/[\s'’]/g, '') ?? null;
}

/** « 12.345 » → 12345 ou, si « sansMilliers », 12. Toujours un entier. */
function enNombreDePas(texte, sansMilliers) {
  if (!sansMilliers && /^\d{1,3}(?:(?:\.\d{3})+|(?:,\d{3})+)$/.test(texte)) return Number(texte.replace(/[.,]/g, ''));
  return Math.round(Number(texte.replace(/[.,](?=.*[.,])/g, '').replace(',', '.')));
}

/**
 * Texte collé → [{ date, nombre }], du plus ancien au plus récent, sans les jours à 0.
 * Lance une erreur au message clair si le texte n'est pas celui du raccourci.
 */
export function lirePasCopies(texte) {
  const dates = [];
  const textes = [];   // les nombres, encore en texte
  for (const brute of String(texte ?? '').split(/[\r\n]+/)) {
    const ligne = brute.replace(/\s+/g, ' ').trim();
    const date = lireDebutDate(ligne);
    if (date) dates.push(date);
    const suite = date ? date.reste.replace(HEURE, '').replace(/^[\s;:,|=–—-]+/, '') : ligne;
    const nombre = extraireNombre(suite);
    if (nombre !== null) textes.push(nombre);
  }
  if (dates.length === 0) {
    throw new Error('Ce texte ne contient pas de pas. Lancez d’abord le raccourci, puis revenez coller.');
  }
  if (dates.length !== textes.length) {
    throw new Error(`Ce texte contient ${pluriel(dates.length, 'date')} et ${pluriel(textes.length, 'nombre')} : il en faut autant. Dans l’action «\u00a0Texte\u00a0» du raccourci, il faut «\u00a0Date de début\u00a0», puis «\u00a0Valeur\u00a0» à la ligne.`);
  }
  // Un jour écrit « 12345 » : l'iPhone n'écrit pas les milliers à part, « 12.345 » vaut donc 12
  const sansMilliers = textes.some((nombre) => /^\d{4}/.test(nombre));
  const nombres = textes.map((nombre) => enNombreDePas(nombre, sansMilliers));

  // 12/27/2026 : mois d'abord (iPhone réglé sur les États-Unis), pour toutes les dates du texte
  const moisDAbord = dates.some((d) => d.chiffres && d.mois > 12);
  const parDate = new Map();
  dates.forEach((d, i) => {
    const [mois, jour] = d.chiffres && moisDAbord ? [d.jour, d.mois] : [d.mois, d.jour];
    const date = `${d.annee}-${deuxChiffres(mois)}-${deuxChiffres(jour)}`;
    if (enIso(new Date(d.annee, mois - 1, jour)) !== date) throw new Error(`Date non comprise : ${jour}/${mois}/${d.annee}.`);
    if (parDate.has(date)) {
      throw new Error('Il y a plusieurs nombres pour le même jour. Dans le raccourci, réglez «\u00a0Grouper par\u00a0» sur «\u00a0Jour\u00a0».');
    }
    parDate.set(date, nombres[i]);
  });
  const jours = [...parDate].map(([date, nombre]) => ({ date, nombre }))
    .filter(({ date, nombre }) => nombre > 0 && date <= aujourdhui())
    .sort((a, b) => a.date.localeCompare(b.date));
  if (jours.length === 0) {
    throw new Error('Tous les jours sont à 0. Vérifiez que Raccourcis a bien accès au nombre de pas (Réglages › Confidentialité et sécurité › Santé › Raccourcis).');
  }
  return jours;
}

/* ==========================================================================
   3. Périodes et graphique
   ========================================================================== */

const PERIODES = {
  semaine: { libelle: '7 j', jours: 7 },
  mois: { libelle: '30 j', jours: 30 },
  annee: { libelle: '1 an', mois: 12 },
};
let periode = 'semaine';   // gardée tant que l'app reste ouverte
let barreChoisie = null;   // clé de la barre touchée ; null = la dernière qui a une valeur

const jourCourt = (dateIso) => dateLocale(dateIso).toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
const jourLong = (dateIso) => dateLocale(dateIso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const moyenne = (nombres) => (nombres.length > 0 ? nombres.reduce((somme, n) => somme + n, 0) / nombres.length : null);

/** Les barres d'une période : { cle, titre, axe (texte sous la barre, ou vide), valeur (ou null) }. */
function barres(pas, cle) {
  const parDate = new Map(pas.map(({ date, nombre }) => [date, nombre]));
  const fin = aujourdhui();
  if (PERIODES[cle].jours) {
    const { jours } = PERIODES[cle];
    return Array.from({ length: jours }, (_, i) => {
      const date = decalerJours(fin, i - jours + 1);
      const axe = jours === 7 ? jourCourt(date) : (jours - 1 - i) % 7 === 0 ? formaterDateCourte(date, { avecJour: false }).replace(/\s\d{4}$/, '') : '';
      return { cle: date, titre: jourLong(date), axe, valeur: parDate.get(date) ?? null };
    });
  }
  // Un an : une barre par mois, à sa moyenne par jour
  const [annee, mois] = fin.split('-').map(Number);
  return Array.from({ length: PERIODES[cle].mois }, (_, i) => {
    const debut = new Date(annee, mois - PERIODES[cle].mois + i, 1);
    const prefixe = enIso(debut).slice(0, 7);
    const complets = pas.filter(({ date }) => date.startsWith(prefixe) && date !== fin).map(({ nombre }) => nombre);
    return {
      cle: prefixe,
      titre: `${debut.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}, moyenne par jour`,
      axe: i % 2 === 1 ? debut.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '') : '',
      valeur: moyenne(complets),
    };
  });
}

/** Graduation « ronde » : 2 à 4 lignes. */
function graduation(maximum) {
  return [500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000].find((pas) => maximum / pas <= 4) ?? 100000;
}

const L = 320;
const H = 180;
const MARGE = { gauche: 42, droite: 4, haut: 10, bas: 24 };

/** Une barre aux coins arrondis en haut, posée sur l'axe. */
function traceBarre(x, y, largeur, bas) {
  const r = Math.min(4, largeur / 2, bas - y);
  return `M${x} ${bas}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + largeur - r}Q${x + largeur} ${y} ${x + largeur} ${y + r}V${bas}Z`;
}

const arrondi = (n) => Math.round(n * 10) / 10;

/** Quelle barre est choisie : celle touchée, sinon la dernière qui a une valeur. */
function indexChoisi(liste) {
  const touchee = liste.findIndex(({ cle }) => cle === barreChoisie);
  return touchee >= 0 ? touchee : liste.findLastIndex(({ valeur }) => valeur !== null);
}

function htmlGraphique(liste) {
  const maximum = Math.max(1000, ...liste.map(({ valeur }) => valeur ?? 0));
  const saut = graduation(maximum);
  const haut = Math.ceil(maximum / saut) * saut;
  const bas = H - MARGE.bas;
  const y = (n) => arrondi(bas - (n / haut) * (bas - MARGE.haut));
  const pasX = (L - MARGE.gauche - MARGE.droite) / liste.length;
  const largeur = arrondi(Math.min(24, pasX - 2));
  const choisie = indexChoisi(liste);

  let grille = '';
  for (let n = 0; n <= haut; n += saut) {
    grille += `<line class="grille" x1="${MARGE.gauche}" x2="${L}" y1="${y(n)}" y2="${y(n)}"/>`
      + `<text class="axe" x="${MARGE.gauche - 6}" y="${y(n) + 4}" text-anchor="end">${formaterMilliers(n)}</text>`;
  }
  const dessins = liste.map(({ cle, axe, valeur }, i) => {
    const gauche = MARGE.gauche + i * pasX;
    const milieu = arrondi(gauche + pasX / 2);
    return `
      <g class="barre-pas${i === choisie ? ' choisie' : ''}" data-action="pas-choisir" data-barre="${cle}">
        <rect class="zone-point" x="${arrondi(gauche)}" y="0" width="${arrondi(pasX)}" height="${H}"/>
        ${valeur ? `<path d="${traceBarre(arrondi(milieu - largeur / 2), Math.min(y(valeur), bas - 2), largeur, bas)}"/>` : ''}
        ${axe ? `<text class="axe" ${milieu > L - 22 && axe.length > 3 ? `x="${L}" text-anchor="end"` : `x="${milieu}" text-anchor="middle"`} y="${H - 6}">${axe}</text>` : ''}
      </g>`;
  }).join('');
  return `<svg class="graphique-suivi graphique-pas" viewBox="0 0 ${L} ${H}" tabindex="0" role="img" aria-label="Pas par ${PERIODES[periode].mois ? 'mois' : 'jour'}. Flèches gauche et droite pour lire chaque barre." aria-describedby="detail-pas">${grille}${dessins}</svg>`;
}

/** Sous le graphique : la barre choisie, et « Corriger » s'il s'agit d'un jour. */
function htmlDetail(liste) {
  const barre = liste[indexChoisi(liste)];
  if (!barre) return '<span class="texte-secondaire">Pas de donnée sur cette période.</span>';
  const jour = barre.cle.length === 10;
  return `
    <span class="detail-pas-texte">
      <strong>${barre.valeur === null ? 'Pas de donnée' : `${formaterMilliers(barre.valeur)} pas`}</strong>
      <span class="texte-secondaire">${barre.titre}${barre.cle === aujourdhui() ? ' (en cours)' : ''}</span>
    </span>
    ${jour ? `<button class="bouton bouton-secondaire bouton-petit" type="button" data-action="pas-noter" data-date="${barre.cle}">${barre.valeur === null ? 'Noter' : 'Corriger'}</button>` : ''}`;
}

/** Les sept derniers jours en miniature, pour la page Activité (décoratif : les nombres sont écrits à côté). */
export function miniBarres(pas) {
  const liste = barres(pas, 'semaine');
  const maximum = Math.max(1, ...liste.map(({ valeur }) => valeur ?? 0));
  const dessins = liste.map(({ axe, valeur }, i) => {
    const x = i * 20 + 3;
    const hauteur = Math.max(3, ((valeur ?? 0) / maximum) * 48);
    return `${valeur ? `<path class="barre" d="${traceBarre(x, arrondi(52 - hauteur), 14, 52)}"/>` : `<rect class="barre-vide" x="${x}" y="50" width="14" height="2"/>`}`
      + `<text class="axe" x="${x + 7}" y="66" text-anchor="middle">${axe.charAt(0).toUpperCase()}</text>`;
  }).join('');
  return `<svg class="mini-barres" viewBox="0 0 140 68" aria-hidden="true">${dessins}</svg>`;
}

/** { nombre, date, moyenne } : le dernier jour connu et la moyenne des sept derniers jours complets ; null sans aucun pas. */
export function resumePas(pas) {
  if (pas.length === 0) return null;
  const fin = aujourdhui();
  const debut = decalerJours(fin, -7);
  const semaine = pas.filter(({ date }) => date >= debut && date < fin).map(({ nombre }) => nombre);
  return { ...pas.at(-1), moyenne: moyenne(semaine) };
}

/* ==========================================================================
   4. L'écran
   ========================================================================== */

function carteChiffres(pas, liste) {
  const { jours } = PERIODES[periode];
  const fin = aujourdhui();
  const debut = jours ? decalerJours(fin, 1 - jours) : `${liste[0].cle}-01`;
  const complets = pas.filter(({ date }) => date >= debut && date < fin);
  const auJour = pas.find(({ date }) => date === fin);
  const meilleur = pas.filter(({ date }) => date >= debut).reduce((max, { nombre }) => Math.max(max, nombre), 0);
  const chiffre = (etiquette, nombre) => `<div><span class="etiquette-chiffre">${etiquette}</span><strong>${nombre ? formaterMilliers(nombre) : '—'}</strong></div>`;
  return `
    <div class="chiffres-suivi">
      ${chiffre('Aujourd’hui', auJour?.nombre)}
      ${chiffre('Moyenne', moyenne(complets.map(({ nombre }) => nombre)))}
      ${chiffre('Meilleur jour', meilleur)}
    </div>`;
}

function htmlTableau(liste) {
  const lignes = liste.filter(({ valeur }) => valeur !== null).reverse()
    .map(({ titre, valeur }) => `<tr><th scope="row">${titre.replace(', moyenne par jour', '')}</th><td class="nombre">${formaterMilliers(valeur)}</td></tr>`).join('');
  if (!lignes) return '';
  return `
    <details class="details">
      <summary>Voir les nombres</summary>
      <table class="tableau-vitesse tableau-pas">
        <thead><tr><th scope="col">${PERIODES[periode].mois ? 'Mois' : 'Jour'}</th><th scope="col" class="nombre">${PERIODES[periode].mois ? 'Pas par jour' : 'Pas'}</th></tr></thead>
        <tbody>${lignes}</tbody>
      </table>
    </details>`;
}

const etape = (n, texte) => `<li class="etape-guide"><span class="numero-etape" aria-hidden="true">${n}</span><span>${texte}</span></li>`;

/** Comment créer le raccourci. Libellés relevés dans Raccourcis en français (iOS 27.3). */
function carteGuide(ouvert) {
  return `
    <section class="carte carte-large">
      <details class="details guide-pas"${ouvert ? ' open' : ''}>
        <summary>Créer le raccourci</summary>
        <p class="texte-secondaire">À faire une seule fois. Apple ne laisse pas une web app lire l’app Santé. L’app Raccourcis, déjà sur votre iPhone, le peut : elle copie vos pas, et vous les collez ici. Rien ne passe par Internet.</p>
        <ol class="liste-etapes">
          ${etape(1, 'Ouvrez <strong>Raccourcis</strong> et touchez <strong>+</strong>. Donnez au raccourci le nom <strong>' + NOM_RACCOURCI + '</strong> : c’est ce nom que le bouton «\u00a0Lancer le raccourci\u00a0» appelle.')}
          ${etape(2, 'Cherchez et ajoutez l’action <strong>Rechercher des échantillons de l’app Santé</strong>. Touchez <strong>Autoriser l’accès</strong>, activez <strong>Nombre de pas</strong>, puis <strong>Autoriser</strong>, et choisissez <strong>Toutes les données enregistrées et futures</strong>.')}
          ${etape(3, 'Dans cette action, le type est déjà <strong>Steps</strong> (les pas). Remplacez <strong>7</strong> jours par <strong>30</strong>, puis réglez <strong>Grouper par</strong> sur <strong>Jour</strong>. Laissez le reste.')}
          ${etape(4, 'Ajoutez l’action <strong>Texte</strong>. Insérez-y la variable <strong>Échantillons de Santé</strong> (au-dessus du clavier) et choisissez <strong>Date de début</strong>. Allez à la ligne, insérez encore <strong>Échantillons de Santé</strong> et laissez <strong>Valeur</strong>.')}
          ${etape(5, 'Ajoutez l’action <strong>Copier dans le presse-papiers</strong>. Le raccourci s’enregistre tout seul.')}
        </ol>
        <p class="encart-bleu">Ensuite, quand vous voulez : <strong>Lancer le raccourci</strong>, revenez dans FA4IT, <strong>Coller les pas</strong>, puis touchez la bulle <strong>Coller</strong> de l’iPhone.</p>
        <p class="texte-secondaire">Au premier lancement, l’iPhone montre le texte et demande s’il peut le transmettre : choisissez de toujours l’autoriser. Comparez ensuite un jour avec l’app Santé.</p>
        <p class="texte-secondaire">Si le raccourci s’arrête sur «\u00a0No Samples Found\u00a0», Raccourcis n’a pas accès aux pas (à activer dans Réglages › Confidentialité et sécurité › Santé › Raccourcis), ou l’app Santé n’en contient aucun.</p>
      </details>
    </section>`;
}

async function ecranPas() {
  const pas = await lirePas();
  const dernierImport = await lireReglage(CLE_IMPORT);
  const liste = barres(pas, periode);
  const donnees = pas.length === 0
    ? `
      <section class="carte">
        <h2>Vos pas, repris de l’app Santé</h2>
        <p class="texte-secondaire">Aucun pas pour l’instant. Créez le raccourci ci-dessous (cinq étapes), lancez-le, puis touchez «\u00a0Coller les pas\u00a0». Vous pouvez aussi noter un jour à la main.</p>
      </section>`
    : `
      <div class="periodes" role="group" aria-label="Période">
        ${Object.entries(PERIODES).map(([cle, { libelle }]) => `<button class="puce-periode${cle === periode ? ' active' : ''}" type="button" data-action="pas-periode" data-periode="${cle}" aria-pressed="${cle === periode}">${libelle}</button>`).join('')}
      </div>
      <section class="carte carte-suivi">
        ${carteChiffres(pas, liste)}
        <div id="graphique-pas">${htmlGraphique(liste)}</div>
        <div class="detail-point detail-pas" id="detail-pas" role="status">${htmlDetail(liste)}</div>
        ${htmlTableau(liste)}
        <p class="texte-secondaire">Moyenne par jour, sans compter aujourd’hui (journée en cours).</p>
      </section>`;
  return {
    titre: 'Pas',
    html: `
      ${donnees}
      <section class="carte">
        <h2>Mettre à jour</h2>
        <p class="texte-secondaire">${dernierImport ? `Dernier import : ${formaterDateHeure(dernierImport)}.` : 'Aucun import pour l’instant.'} Chaque import reprend les 30 derniers jours.</p>
        <div class="rangee">
          <a class="bouton bouton-secondaire bouton-petit" href="shortcuts://run-shortcut?name=${encodeURIComponent(NOM_RACCOURCI)}">Lancer le raccourci</a>
          <button class="bouton bouton-secondaire bouton-petit" type="button" data-action="pas-noter">Noter un jour</button>
        </div>
      </section>
      ${carteGuide(pas.length === 0)}
    `,
    actions: `
      <a class="bouton bouton-secondaire bouton-retour" href="#/activite">‹ Activité</a>
      <button class="bouton" type="button" data-action="pas-coller">Coller les pas</button>`,
  };
}

/* ==========================================================================
   5. Les boutons
   ========================================================================== */

/** Montre une autre barre, sans redessiner l'écran. */
async function choisir(cle) {
  if (cle === barreChoisie) return;
  barreChoisie = cle;
  for (const barre of document.querySelectorAll('.barre-pas')) barre.classList.toggle('choisie', barre.dataset.barre === cle);
  const detail = htmlDetail(barres(await lirePas(), periode));
  if (barreChoisie === cle && document.getElementById('detail-pas')) document.getElementById('detail-pas').innerHTML = detail;
}

// Souris ou trackpad : survoler une barre suffit
document.addEventListener('pointerover', ({ target, pointerType }) => {
  const barre = pointerType === 'mouse' && target.closest?.('.barre-pas');
  if (barre) choisir(barre.dataset.barre);
});

// Clavier : flèches gauche et droite sur le graphique
document.addEventListener('keydown', (evenement) => {
  const sens = { ArrowLeft: -1, ArrowRight: 1 }[evenement.key];
  if (!sens || !evenement.target.classList?.contains('graphique-pas')) return;
  evenement.preventDefault();
  const toutes = [...evenement.target.querySelectorAll('.barre-pas')];
  const actuelle = toutes.findIndex((barre) => barre.classList.contains('choisie'));
  const suivante = toutes[Math.min(toutes.length - 1, Math.max(0, actuelle + sens))];
  if (suivante) choisir(suivante.dataset.barre);
});

/**
 * « Coller les pas » : lit le presse-papiers (l'iPhone montre sa bulle « Coller »). S'il refuse,
 * ou si le texte n'est pas celui du raccourci, une fenêtre permet de coller à la main.
 */
async function coller() {
  let texte = '';
  let souci = '';
  try {
    texte = await navigator.clipboard.readText();
    if (!texte.trim()) souci = 'Le presse-papiers est vide. Lancez d’abord le raccourci.';
  } catch {
    souci = 'Touchez longuement le cadre, puis «\u00a0Coller\u00a0».';
  }
  let jours = null;
  while (!jours) {
    if (texte.trim()) {
      try {
        jours = lirePasCopies(texte);
        break;
      } catch (erreur) {
        souci = erreur.message;
      }
    }
    const reponse = await demander({
      titre: 'Coller les pas',
      valider: 'Importer',
      contenu: `
        <p role="alert">${echapper(souci)}</p>
        <div class="groupe">
          <label class="etiquette" for="texte-pas">Texte copié par le raccourci</label>
          <textarea id="texte-pas" class="champ" name="texte" rows="5" autocapitalize="off" autocomplete="off" spellcheck="false">${echapper(texte)}</textarea>
        </div>`,
    });
    if (!reponse) return;
    texte = reponse.texte;
    if (!texte.trim()) souci = 'Le cadre est vide : collez-y le texte copié par le raccourci.';
  }

  const importAvant = await lireReglage(CLE_IMPORT);
  const avant = await enregistrerPas(jours);
  await ecrireReglage(CLE_IMPORT, new Date().toISOString());
  barreChoisie = null;
  afficherMessage(`${pluriel(jours.length, 'jour')} de pas à jour`, {
    annuler: async () => {
      await enregistrerPas(avant);
      await ecrireReglage(CLE_IMPORT, importAvant);
      signalerChangement();
    },
  });
  signalerChangement();
}

/** Note ou corrige un jour à la main. */
async function noter(bouton) {
  const pas = await lirePas();
  const date = bouton.dataset.date ?? aujourdhui();
  const connu = bouton.dataset.date ? pas.find((jour) => jour.date === date)?.nombre ?? null : null;
  const reponse = await demander({
    titre: connu === null ? 'Noter les pas d’un jour' : 'Corriger les pas',
    valider: 'Enregistrer',
    autre: connu === null ? '' : 'Effacer ce jour',
    contenu: `
      <div class="groupe">
        <label class="etiquette" for="pas-date">Date</label>
        <input id="pas-date" class="champ" name="date" type="date" value="${date}" max="${aujourdhui()}" required>
      </div>
      <div class="groupe">
        <label class="etiquette" for="pas-nombre">Nombre de pas</label>
        <input id="pas-nombre" class="champ" name="nombre" type="text" inputmode="numeric" autocomplete="off" pattern="[0-9 \u202f\u00a0]{1,8}" title="Un nombre entier, par exemple 8500" value="${connu ?? ''}" required>
      </div>`,
  });
  if (!reponse) return;
  const change = reponse.autre ? { date, nombre: null } : { date: reponse.date, nombre: Number(reponse.nombre.replace(/\s/g, '')) };
  const avant = await enregistrerPas([change]);
  barreChoisie = change.date;
  afficherMessage(change.nombre === null ? 'Jour effacé' : `${formaterMilliers(change.nombre)} pas le ${formaterDateCourte(change.date)}`, {
    annuler: async () => {
      await enregistrerPas(avant);
      signalerChangement();
    },
  });
  signalerChangement();
}

/* ==========================================================================
   6. Ce que app.js utilise
   ========================================================================== */

export const ecransPas = {
  pas: { onglet: 'activite', afficher: ecranPas },
};

export const boutonsPas = {
  'pas-coller': coller,
  'pas-noter': noter,
  'pas-choisir': (barre) => choisir(barre.dataset.barre),
  'pas-periode': (bouton) => {
    periode = bouton.dataset.periode;
    barreChoisie = null;
    signalerChangement();
  },
};
