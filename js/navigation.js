// FA 4 IT — js/navigation.js (v19, transitions refaites en v30)
// Les déplacements d'un écran à l'autre :
// 1. la « pile » des écrans visités, comme un paquet de cartes : chaque nouvel écran
//    se pose sur le dessus ; revenir en arrière retire la carte du dessus ;
// 2. les transitions : un écran s'ouvre en cercle depuis l'endroit touché, comme un disque,
//    et s'y referme au retour ; les onglets glissent vers la gauche ou la droite ;
// 3. le bouton de retour, en haut à gauche, qui ramène à l'écran d'où l'on vient ;
// 4. le geste de retour : glisser le doigt depuis le bord gauche de l'écran.
// Avec le réglage « Réduire les animations » de l'iPhone, il ne reste qu'un fondu très court.

import { ecrireTitre, suivreDefilement } from './ui.js';

const racine = document.documentElement;
const CLE_PILE = 'fa4it-pile';   // la pile est gardée le temps que l'app reste ouverte
const BORD = 24;                  // largeur (px) de la bande du bord gauche où le geste commence

/* ==========================================================================
   1. La pile des écrans
   Chaque étape de l'historique porte son numéro (history.state.n).
   pile[n] = { h: adresse, titre, defilement, ouverts, point }
   point = [x, y] : l'endroit de l'écran d'où il s'est ouvert
   ========================================================================== */

let pile = [];
let courant = 0;   // numéro de l'écran affiché

function lirePile() {
  try {
    const p = JSON.parse(sessionStorage.getItem(CLE_PILE) ?? '[]');
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
}

function ecrirePile() {
  try {
    sessionStorage.setItem(CLE_PILE, JSON.stringify(pile));
  } catch {
    /* stockage indisponible : la pile reste en mémoire, c'est suffisant */
  }
}

/** Au lancement : on numérote l'étape en cours (0 pour une app qui démarre). */
export function demarrerPile() {
  try { history.scrollRestoration = 'manual'; } catch { /* sans importance */ }
  const n = history.state?.n;
  if (Number.isInteger(n)) {
    courant = n;
    pile = lirePile();
  } else {
    courant = 0;
    pile = [];
    history.replaceState({ n: 0 }, '');
  }
  pile[courant] = { ...(pile[courant] ?? {}), h: location.hash };
  ecrirePile();
}

/** Garde la position de l'écran que l'on quitte (défilement et parties ouvertes). */
function sauverPosition(n) {
  if (!pile[n]) return;
  pile[n].defilement = window.scrollY;
  pile[n].ouverts = [...document.querySelectorAll('#ecran details')].map((d) => d.open);
}

/** Remet l'écran comme on l'avait laissé. */
function restaurerPosition(entree) {
  const details = [...document.querySelectorAll('#ecran details')];
  if (entree?.ouverts?.length === details.length) {
    details.forEach((d, i) => { d.open = entree.ouverts[i]; });
  }
  window.scrollTo(0, entree?.defilement ?? 0);
  suivreDefilement();
}

/** Le titre de l'écran affiché (pour le bouton de retour de l'écran suivant). */
export function noterTitre(titre) {
  if (!pile[courant]) return;
  pile[courant].titre = titre;
  ecrirePile();
}

/* --------------------------------------------------------------------------
   Ce que l'on vient de toucher (onglet, retour, autre lien) : noté au moment du toucher,
   lu quand l'adresse change, pour choisir la bonne transition et savoir d'où elle part.
   -------------------------------------------------------------------------- */

let indice = null;
let animeParSafari = false;      // Safari a déjà animé le retour (geste du navigateur)
let etapeDejaAffichee = null;     // le geste de retour a déjà affiché cet écran

function noterIndice(nouvelIndice) {
  indice = { ...nouvelIndice, moment: performance.now() };
}

function lireIndice() {
  const i = indice;
  indice = null;
  return i && performance.now() - i.moment < 1500 ? i : null;
}

const estAccueil = (h) => ['', '#', '#/', '#/accueil'].includes(h);

/**
 * Appelée à chaque changement d'adresse : met la pile à jour et dit comment animer.
 * Renvoie null quand l'écran est déjà affiché (fin d'un geste de retour).
 */
export function noterChangementAdresse() {
  const n = history.state?.n;
  if (etapeDejaAffichee !== null && n === etapeDejaAffichee) {
    courant = n;
    etapeDejaAffichee = null;
    ecrirePile();
    return null;
  }
  const quitte = courant;
  const ecranQuitte = pile[quitte];
  sauverPosition(quitte);
  const touche = lireIndice();
  const point = touche?.point ?? null;
  let type;
  let restaurer = false;
  let depart = point;   // le centre du cercle

  if (!Number.isInteger(n)) {
    // Nouvelle étape (lien, bouton) : elle se pose sur le dessus de la pile
    courant = quitte + 1;
    history.replaceState({ n: courant }, '');
    pile.length = courant;
    pile[courant] = { h: location.hash, point };
    type = { onglet: 'onglet', retour: 'arriere' }[touche?.type] ?? 'avant';
  } else {
    // Retour (ou avance) dans l'historique : on retrouve l'écran tel qu'on l'avait laissé
    courant = n;
    pile[courant] = { ...(pile[courant] ?? {}), h: location.hash };
    restaurer = touche?.type !== 'onglet';
    type = touche?.type === 'onglet' ? 'onglet' : n < quitte ? 'arriere' : 'avant';
    depart = n < quitte ? ecranQuitte?.point : pile[courant].point;   // il se referme là où il s'était ouvert
  }
  ecrirePile();
  const sansAnimationIci = animeParSafari;
  animeParSafari = false;
  return { type: sansAnimationIci ? null : type, point: depart, duDisque: touche?.duDisque === true, restaurer };
}

let ligneAMontrer = null;   // une série à remettre à l'écran après le retour (bouton de retour)

/** Remet l'écran affiché dans la position gardée (après un retour). */
export function restaurerPositionCourante() {
  restaurerPosition(pile[courant]);
  const ligne = ligneAMontrer && document.getElementById(ligneAMontrer);
  ligneAMontrer = null;
  if (ligne) {
    const repli = ligne.closest('details');
    if (repli && !repli.open) repli.open = true;   // ex. échauffement replié
    ligne.scrollIntoView({ block: 'center' });
  }
}

/**
 * Pour le code des écrans : aller à une adresse. Si c'est l'écran d'où l'on vient,
 * on y revient (comme le bouton de retour), sinon on pose un nouvel écran.
 */
export function allerA(adresse) {
  if (pile[courant - 1]?.h === adresse) {
    window.history.back();
  } else {
    location.hash = adresse;
  }
}

/** Fin d'un écran (v30) : revient à l'accueil ou à « adresse » si l'on en vient, sinon va à « adresse ». */
export function quitterVers(adresse) {
  const avant = pile[courant - 1]?.h;
  if (avant !== undefined && estAccueil(avant)) window.history.back();
  else allerA(adresse);
}

/** Change l'adresse de l'écran affiché sans créer d'étape (ex. autre charge dans « Évolution »). */
export function remplacerAdresse(adresse) {
  history.replaceState({ n: courant }, '', adresse);
  if (pile[courant]) pile[courant].h = adresse;
  ecrirePile();
  window.dispatchEvent(new Event('adresse-remplacee'));
}

/* ==========================================================================
   2. Les transitions
   ========================================================================== */

/** Vrai si rien ne doit bouger (iPhone réglé sur « Réduire les animations »). */
export function sansAnimation() {
  return typeof Element.prototype.animate !== 'function'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const page = () => document.getElementById('page');

const DUREES = { avant: 620, arriere: 480, entree: 360, attente: 110, sortie: 150, fondu: 160, geste: 320 };   // en millisecondes
const REGULIER = 'cubic-bezier(.45, 0, .55, 1)';   // le cercle : même vitesse au départ et à l'arrivée, pour qu'on le voie
const POSE = 'cubic-bezier(.33, 1, .68, 1)';        // les onglets : arrivée douce
const LISERE = 12;                                  // épaisseur du bord rouge du cercle, comme celui du disque
const RECUL = 'scale(.95)';                         // l'écran du dessous recule un peu

let finir = null;   // termine tout de suite la transition en cours

/**
 * Met l'écran affiché de côté, dans une copie posée par-dessus la page : ses éléments y sont
 * déplacés (pas copiés), et « page » est prête pour l'écran suivant.
 */
function mettreDeCote() {
  const origine = page();
  const ecran = document.getElementById('ecran');
  const fantome = document.createElement('div');
  fantome.className = 'fantome';
  fantome.inert = true;
  const copie = origine.cloneNode(false);
  copie.append(...[...origine.children].map((enfant) => enfant.cloneNode(enfant !== ecran)));
  copie.removeAttribute('id');
  copie.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));
  copie.style.paddingBottom = getComputedStyle(origine).paddingBottom;
  const contenu = copie.lastElementChild;
  const defilement = window.scrollY;
  contenu.append(...ecran.childNodes);
  fantome.append(copie);
  origine.after(fantome);   // après « page » : getElementById trouve d'abord le nouvel écran
  fantome.scrollTop = defilement;
  return { fantome, copie, contenu };
}

/** Un point de l'écran, vu depuis le coin d'un élément. */
function pointDans(element, [x, y]) {
  const cadre = element.getBoundingClientRect();
  return `${x - cadre.left}px ${y - cadre.top}px`;
}

const milieu = () => [window.innerWidth / 2, window.innerHeight / 2];

/** La place de la page en cours dans le menu : pour savoir si l'on va vers la droite ou vers la gauche. */
const rangDansLeMenu = () => [...document.querySelectorAll('.menu-lien')].findIndex((lien) => lien.hasAttribute('aria-current'));

/**
 * Change d'écran : « appliquer » remplace le contenu. L'ancien écran reste à côté le temps de
 * l'animation ; le nouveau est déjà le vrai : on peut le toucher et le faire défiler tout de suite.
 * Types : avant, arriere, onglet (null = sans animation).
 */
export async function jouerTransition(type, appliquer, { point = null, duDisque = false } = {}) {
  finir?.();
  if (!type) {
    appliquer();
    return;
  }
  if (sansAnimation()) {
    appliquer();
    page().animate?.([{ opacity: 0 }, { opacity: 1 }], DUREES.fondu);
    poserFocus();
    return;
  }

  const rangAvant = rangDansLeMenu();
  const { fantome } = mettreDeCote();
  appliquer();
  poserFocus();
  const nouveau = page();
  const animations = [];
  let anneau = null;

  if (type === 'onglet') {
    const sens = rangDansLeMenu() >= rangAvant ? 1 : -1;
    nouveau.classList.add('dessus');
    animations.push(
      nouveau.animate([{ opacity: 0, transform: `translateX(${64 * sens}px)` }, { opacity: 1, transform: 'none' }],
        { duration: DUREES.entree, delay: DUREES.attente, easing: POSE, fill: 'backwards' }),
      fantome.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-32 * sens}px)` }],
        { duration: DUREES.sortie, easing: POSE, fill: 'forwards' }),
    );
  } else {
    const ouvre = type === 'avant';
    const centre = point ?? milieu();
    const [x, y] = centre;
    const rayon = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 10;
    const dessus = ouvre ? nouveau : fantome;
    const dessous = ouvre ? fantome : nouveau;
    const options = { duration: ouvre ? DUREES.avant : DUREES.arriere, easing: REGULIER, fill: 'both', direction: ouvre ? 'normal' : 'reverse' };
    const cercle = (element, de, a) => {
      const ou = pointDans(element, centre);
      return element.animate([{ clipPath: `circle(${de}px at ${ou})` }, { clipPath: `circle(${a}px at ${ou})` }], options);
    };
    anneau = document.createElement('div');
    anneau.className = 'anneau';
    fantome.after(anneau);
    dessus.classList.add('dessus');
    dessous.style.transformOrigin = pointDans(dessous, milieu());
    animations.push(
      cercle(dessus, ouvre ? 24 : 0, rayon),
      cercle(anneau, ouvre ? 24 + LISERE : 0, rayon + LISERE),
      dessous.animate([{ transform: 'none' }, { transform: RECUL }], options),
    );
    // Depuis « Commencer la séance », l'écran sort du grand disque, qui tourne
    const disque = duDisque && fantome.querySelector('.grand-disque');
    if (disque) animations.push(disque.animate([{ transform: 'none' }, { transform: 'rotate(-70deg) scale(1.5)' }], options));
  }

  const fin = () => {
    if (finir !== fin) return;
    finir = null;
    clearTimeout(minuteur);
    animations.forEach((animation) => animation.cancel());
    fantome.remove();
    anneau?.remove();
    nouveau.classList.remove('dessus');
    nouveau.style.transformOrigin = '';
  };
  finir = fin;
  // Un minuteur plutôt que « finished » : il passe même si l'iPhone suspend les animations (app en arrière-plan)
  const minuteur = setTimeout(fin, { avant: DUREES.avant, arriere: DUREES.arriere, onglet: DUREES.attente + DUREES.entree }[type] + 30);
}

/** VoiceOver et le clavier reprennent au titre du nouvel écran. */
function poserFocus() {
  document.getElementById('titre').focus({ preventScroll: true });
}

// Toucher l'ancien écran pendant l'animation la termine : on n'attend jamais
document.addEventListener('pointerdown', (evenement) => {
  if (finir && !page().contains(evenement.target)) finir();
}, { capture: true, passive: true });

/* ==========================================================================
   3. Le bouton de retour
   ========================================================================== */

/**
 * S'il y a un écran d'avant, le bouton de retour y ramène, et le dit à VoiceOver.
 * S'il va déjà là où le bouton menait (ex. la liste des séances), il garde son nom.
 */
export function preparerBoutonRetour(n = courant) {
  const bouton = document.querySelector('#haut-retour .bouton-retour');
  const precedent = pile[n - 1];
  if (!bouton || !precedent) return;
  const destinationHabituelle = bouton.getAttribute('href') ?? bouton.dataset.adresse ?? null;
  if (precedent.h !== destinationHabituelle && precedent.titre) bouton.setAttribute('aria-label', `Retour : ${precedent.titre}`);
  bouton.dataset.retourPile = '';
}

/** Le dernier accueil de la pile (pour que l'onglet Accueil y revienne au lieu d'empiler). */
function etapeAccueil() {
  for (let i = courant - 1; i >= 0; i -= 1) {
    if (estAccueil(pile[i]?.h)) return i;
  }
  return null;
}

/** L'endroit touché, ou le milieu de l'élément (clavier, VoiceOver). */
function pointTouche(evenement, element) {
  if (evenement.detail > 0 && (evenement.clientX || evenement.clientY)) return [evenement.clientX, evenement.clientY];
  const cadre = element.getBoundingClientRect();
  return [cadre.left + cadre.width / 2, cadre.top + cadre.height / 2];
}

// Écouté « en premier » (phase de capture), avant les actions des boutons de app.js
document.addEventListener('click', (evenement) => {
  const element = evenement.target.closest('a, button');
  if (!element) return;
  const point = pointTouche(evenement, element);

  if (element.matches('#haut-retour .bouton-retour[data-retour-pile]')) {
    evenement.preventDefault();
    evenement.stopPropagation();
    ligneAMontrer = element.dataset.ligne ?? null;
    window.history.back();
    return;
  }
  if (element.classList.contains('bouton-retour')) {
    noterIndice({ type: 'retour', point });
    return;
  }
  if (element.matches('a[data-remplacer]')) {
    // Un simple choix dans le même écran (ex. série 1 · 2 · 3) : pas de nouvelle étape, pas d'animation
    evenement.preventDefault();
    remplacerAdresse(element.getAttribute('href'));
    return;
  }
  // Les onglets, et le menu quand il est une colonne : l'écran glisse sur le côté
  const colonne = window.matchMedia('(min-width: 1000px)').matches;
  if (element.matches('.onglet') || (colonne && element.matches('.menu a'))) {
    const adresse = element.getAttribute('href');
    if (adresse === location.hash) {
      if (element.matches('.onglet')) window.scrollTo({ top: 0, behavior: sansAnimation() ? 'auto' : 'smooth' });
      return;
    }
    noterIndice({ type: 'onglet' });
    const i = estAccueil(adresse) ? etapeAccueil() : null;
    if (i !== null) {
      evenement.preventDefault();
      window.history.go(i - courant);
    }
    return;
  }
  const disque = element.hasAttribute('data-depuis-disque') && document.querySelector('#ecran .grand-disque');
  if (disque) {
    const cadre = disque.getBoundingClientRect();
    noterIndice({ type: 'avant', duDisque: true, point: [cadre.left + cadre.width / 2, cadre.top + cadre.height / 2] });
    return;
  }
  noterIndice({ type: 'avant', point });
}, true);

// Retour fait par Safari lui-même (dans le navigateur, pas dans l'app installée) : déjà animé
window.addEventListener('popstate', (evenement) => {
  animeParSafari = Boolean(evenement.hasUAVisualTransition);
});

/* ==========================================================================
   4. Le geste de retour : glisser depuis le bord gauche
   L'écran suit le doigt et découvre celui d'avant. En lâchant après un tiers de l'écran
   (ou d'un geste vif), on revient ; sinon il se remet en place.
   ========================================================================== */

let outils = null;      // fourni par app.js : { preparerVue, appliquerVue, allumerAdresse, garderEcranAllume, gesteAutorise }
let geste = null;       // le geste en cours
let finGeste = Promise.resolve();

/** app.js donne ici de quoi préparer et afficher un écran. */
export function configurerNavigation(outilsApp) {
  outils = outilsApp;
}

/** Pour app.js : attendre la fin d'un geste avant de redessiner l'écran. */
export const attendreFinGeste = () => finGeste;

// L'app installée sur l'écran d'accueil n'a pas de geste « retour » : on le fournit.
// Dans Safari (navigateur), Safari a déjà le sien.
const appInstallee = () => window.navigator.standalone === true
  || window.matchMedia('(display-mode: standalone)').matches
  || racine.dataset.gesteRetour === 'partout';

function gestePossible() {
  return appInstallee()
    && outils
    && !geste
    && courant > 0
    && pile[courant - 1]
    && document.getElementById('menu')?.hidden !== false
    && !finir
    && outils.gesteAutorise();
}

document.addEventListener('touchstart', (evenement) => {
  if (evenement.touches.length !== 1) return;
  const doigt = evenement.touches[0];
  if (doigt.clientX > BORD || !gestePossible()) return;
  geste = {
    x0: doigt.clientX, y0: doigt.clientY, dx: 0, actif: false, lache: false,
    points: [{ x: doigt.clientX, t: evenement.timeStamp }],
  };
}, { passive: true });

document.addEventListener('touchmove', (evenement) => {
  if (!geste || geste.lache) return;
  const doigt = evenement.touches[0];
  const dx = doigt.clientX - geste.x0;
  const dy = doigt.clientY - geste.y0;
  if (!geste.actif) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {   // c'est un défilement vertical
      geste = null;
      return;
    }
    if (dx < 10) return;
    geste.actif = true;
    finGeste = demarrerGeste();
  }
  evenement.preventDefault();   // la page ne défile pas pendant le geste
  geste.dx = Math.max(0, dx);
  geste.points.push({ x: doigt.clientX, t: evenement.timeStamp });
  if (geste.points.length > 5) geste.points.shift();
  geste.suivre?.();
}, { passive: false });

function lacher() {
  if (!geste) return;
  if (!geste.actif) {
    geste = null;
    return;
  }
  geste.lache = true;
  geste.relacher?.();
}
document.addEventListener('touchend', lacher);
document.addEventListener('touchcancel', () => {
  if (geste) geste.annule = true;
  lacher();
});

/** Vitesse du doigt à la fin du geste, en pixels par milliseconde. */
function vitesseDoigt() {
  const p = geste.points;
  if (p.length < 2) return 0;
  const premier = p[0];
  const dernier = p[p.length - 1];
  return (dernier.x - premier.x) / Math.max(1, dernier.t - premier.t);
}

const decider = () => !geste.annule && (geste.dx / window.innerWidth > 0.33 || (vitesseDoigt() > 0.35 && geste.dx > 20));

/** Place l'écran quitté et celui du dessous : p va de 0 (rien n'a bougé) à 1 (on est revenu). */
function placer(fantome, p) {
  fantome.style.transform = `translateX(${(p * 100).toFixed(2)}%)`;
  page().style.transform = p < 1 ? `scale(${(0.95 + 0.05 * p).toFixed(4)})` : '';
}

/** Termine le mouvement tout seul, de l'endroit où le doigt s'est levé jusqu'à « vers ». */
function amener(fantome, depuis, vers) {
  const duree = Math.max(140, Math.abs(vers - depuis) * DUREES.geste);
  const debut = performance.now();
  return new Promise((fini) => {
    const image = (maintenant) => {
      const t = Math.min(1, Math.max(0, (maintenant - debut) / duree));
      placer(fantome, depuis + (vers - depuis) * (1 - (1 - t) ** 3));
      if (t < 1) requestAnimationFrame(image);
      else fini();
    };
    requestAnimationFrame(image);
  });
}

async function demarrerGeste() {
  const etape = courant - 1;
  const cible = pile[etape];
  sauverPosition(courant);
  const ecranQuitte = pile[courant];

  // Sans animation : on revient simplement en arrière si le geste est assez long
  if (sansAnimation()) {
    await new Promise((fini) => { geste.relacher = fini; });
    const ok = decider();
    geste = null;
    if (ok) window.history.back();
    return;
  }

  let vue;
  try {
    vue = await outils.preparerVue(cible.h);
  } catch {
    geste = null;
    return;
  }

  // Ce qui est à l'écran est mis de côté (pas redessiné) : si le geste est annulé, on le remet tel quel.
  const garder = (id) => { const f = document.createDocumentFragment(); f.append(...document.getElementById(id).childNodes); return f; };
  const mise = {
    titre: document.getElementById('titre-compact').textContent,
    sansRetour: document.getElementById('haut').hidden,
    classes: document.body.className,
    titreDocument: document.title,
    hash: location.hash,
    allume: page().dataset.allume === 'oui',
  };
  const { fantome, contenu } = mettreDeCote();
  for (const id of ['haut-retour', 'haut-droite', 'actions']) mise[id] = garder(id);
  fantome.classList.add('dessus');
  outils.appliquerVue(vue, cible.h);
  preparerBoutonRetour(etape);
  restaurerPosition(cible);
  const nouveau = page();
  nouveau.style.transformOrigin = pointDans(nouveau, milieu());

  const progression = () => Math.min(1, geste.dx / window.innerWidth);
  placer(fantome, progression());
  geste.suivre = () => placer(fantome, progression());
  if (!geste.lache) await new Promise((fini) => { geste.relacher = fini; });
  geste.suivre = null;

  const revenir = decider();
  await amener(fantome, progression(), revenir ? 1 : 0);
  nouveau.style.transform = '';
  nouveau.style.transformOrigin = '';
  geste = null;
  if (revenir) {
    // L'écran d'avant est affiché : on recule l'historique sans le redessiner
    fantome.remove();
    etapeDejaAffichee = etape;
    window.history.back();
    return;
  }
  // On remet l'écran d'origine, puis on retire la copie (invisible : c'est la même image)
  document.getElementById('ecran').replaceChildren(...contenu.childNodes);
  for (const id of ['haut-retour', 'haut-droite', 'actions']) document.getElementById(id).replaceChildren(mise[id]);
  document.getElementById('haut').hidden = mise.sansRetour;
  ecrireTitre(mise.titre);
  outils.allumerAdresse(mise.hash);
  document.body.className = mise.classes;
  document.title = mise.titreDocument;
  outils.garderEcranAllume(mise.allume);
  restaurerPosition(ecranQuitte);
  fantome.remove();
}
