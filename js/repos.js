// FA 4 IT — js/repos.js
// Pendant la séance (v22) : le minuteur de repos et l'écran qui reste allumé.
//
// Le minuteur démarre quand une série de travail est cochée « Faite » (ou avec le
// bouton « Repos » de l'exercice). Sa durée vient des consignes du coach :
//   « Repos 3-6 min » → décompte jusqu'à 3 min, puis l'app compte le repos écoulé
//   et prévient quand les 6 min sont dépassées.
// Sans consigne, c'est la durée par défaut (Sauvegarde › Vos réglages).
//
// Il ne dépend pas de l'écran affiché : on garde l'HEURE de départ (pas un compteur),
// donc il reste juste si l'on change d'écran, si l'iPhone se verrouille ou si l'app est
// rouverte. Limite d'iOS : iPhone verrouillé, une web app est en pause et ne peut pas
// sonner ; c'est pour cela que l'écran reste allumé pendant la séance.

import { lireReglage, ecrireReglage } from './db.js';
import { afficherMessage, echapper, sansCoupure } from './ui.js';

const CLE_MINUTEUR = 'fa4it-repos';          // localStorage : le repos en cours
const CLE_REGLAGES = 'reglagesSeance';       // base : les réglages ci-dessous
const REGLAGES_PAR_DEFAUT = { auto: true, duree: 180, son: true, ecran: true };
const OUBLI = 15 * 60;                       // s : après 15 min de trop, le minuteur s'arrête seul
const DUREES = [60, 90, 120, 150, 180, 240, 300, 360, 480];   // s : choix de la durée par défaut

/* ==========================================================================
   1. Réglages
   ========================================================================== */

let reglages = { ...REGLAGES_PAR_DEFAUT };

/** Lit les réglages et les garde sous la main (un son doit partir juste après un appui). */
export async function chargerReglagesSeance() {
  reglages = { ...REGLAGES_PAR_DEFAUT, ...(await lireReglage(CLE_REGLAGES, {})) };
  return reglages;
}

/** Les réglages, dans Sauvegarde › Vos réglages. */
export async function carteReglagesSeance() {
  const { auto, duree, son, ecran } = await chargerReglagesSeance();
  const interrupteur = (cle, titre, aide, actif) => `
    <label class="ligne-reglage">
      <span class="ligne-reglage-texte"><strong>${titre}</strong><span class="texte-secondaire">${sansCoupure(aide).replace('« ', '«\u00a0')}</span></span>
      <input type="checkbox" role="switch" class="interrupteur" data-changement="reglage-seance" data-reglage="${cle}"${actif ? ' checked' : ''}>
    </label>`;
  return `
    <section class="carte carte-reglages">
      <h2>Pendant la séance</h2>
      ${interrupteur('auto', 'Minuteur de repos', 'Démarre quand vous cochez une série « Faite ».', auto)}
      <label class="ligne-reglage">
        <span class="ligne-reglage-texte"><strong>Repos par défaut</strong><span class="texte-secondaire">Quand le coach n’en indique pas.</span></span>
        <span class="choix"><select class="champ" data-changement="reglage-seance" data-reglage="duree">
          ${DUREES.map((s) => `<option value="${s}"${s === duree ? ' selected' : ''}>${ecrireDuree(s)}</option>`).join('')}
        </select></span>
      </label>
      ${interrupteur('son', 'Son à la fin du repos', 'Se mélange à votre musique ; muet si l’iPhone est en silencieux.', son)}
      ${interrupteur('ecran', 'Écran toujours allumé', 'Seulement dans une séance en cours.', ecran)}
    </section>
  `;
}

async function changerReglage(champ) {
  const cle = champ.dataset.reglage;
  const valeur = champ.type === 'checkbox' ? champ.checked : Number(champ.value);
  await ecrireReglage(CLE_REGLAGES, { ...(await chargerReglagesSeance()), [cle]: valeur });
  await chargerReglagesSeance();
  afficherMessage('Réglage enregistré');
}

/* ==========================================================================
   2. Durées
   ========================================================================== */

/** 150 → « 2 min 30 » ; 180 → « 3 min » ; 45 → « 45 s ». */
export function ecrireDuree(secondes) {
  const minutes = Math.floor(secondes / 60);
  const reste = secondes % 60;
  if (minutes === 0) return `${reste}\u00a0s`;
  return `${minutes}\u00a0min${reste > 0 ? `\u00a0${String(reste).padStart(2, '0')}` : ''}`;
}

/** Fourchette : « 3-6 min », « 2 min 30 »… */
function ecrireFourchette({ min, max }) {
  if (min === max) return ecrireDuree(min);
  if (min % 60 === 0 && max % 60 === 0) return `${min / 60}-${max / 60}\u00a0min`;
  return `${ecrireDuree(min)} à ${ecrireDuree(max)}`;
}

/** 178 → « 2:58 » */
function ecrireChrono(secondes) {
  return `${Math.floor(secondes / 60)}:${String(secondes % 60).padStart(2, '0')}`;
}

/**
 * Repos demandé par le coach, lu dans les consignes : { min, max } en secondes, ou null.
 * Comprend « Repos 3-6 min », « Repos 2 min 30 », « Repos 2'30 », « Repos 90 s », « Repos 3 ».
 * Sans unité, ou si les minutes sont trop grandes pour un repos (« 90 min »), un nombre
 * supérieur à 20 est compris en secondes.
 */
export function lireRepos(consignes) {
  const texte = /repos\s*:?\s*([^·\n]+)/i.exec(consignes ?? '')?.[1];
  if (!texte) return null;
  const compose = /(\d+)\s*(?:min|mn|m|['’′])\s*([0-5]\d)(?!\d)/i.exec(texte);
  if (compose) {
    const secondes = Number(compose[1]) * 60 + Number(compose[2]);
    return { min: secondes, max: secondes };
  }
  const simple = /(\d+(?:[.,]\d+)?)(?:\s*(?:min|mn|['’′])?\s*(?:-|–|à)\s*(\d+(?:[.,]\d+)?))?\s*(s\b|sec|["″”])?/i.exec(texte);
  if (!simple) return null;
  const nombres = [simple[1], simple[2] ?? simple[1]].map((n) => Number(n.replace(',', '.')));
  const enSecondes = Boolean(simple[3]) || Math.max(...nombres) > 20;
  const [a, b] = nombres.map((n) => Math.round(enSecondes ? n : n * 60));
  if (!(Math.min(a, b) > 0)) return null;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/** Repos d'un exercice : celui du coach, sinon la durée par défaut. */
function reposDe(exercice) {
  return lireRepos(exercice.consignes) ?? { min: reglages.duree, max: reglages.duree };
}

/* ==========================================================================
   3. Le minuteur
   ========================================================================== */

let repos = null;       // { debut (ms), min, max (s), suite, adresse, serie, sonne }
let minuteur = null;

function lireMinuteur() {
  try {
    const lu = JSON.parse(localStorage.getItem(CLE_MINUTEUR));
    return lu && Number.isFinite(lu.debut) && lu.min > 0 && lu.max >= lu.min ? lu : null;
  } catch {
    return null;
  }
}

function garderMinuteur() {
  try {
    if (repos) localStorage.setItem(CLE_MINUTEUR, JSON.stringify(repos));
    else localStorage.removeItem(CLE_MINUTEUR);
  } catch { /* stockage plein ou bloqué : le minuteur marche quand même */ }
}

/** Un bouton qui lance un repos { min, max } ; « adresse » : l'écran où ramène le minuteur. */
function htmlBoutonRepos(fourchette, adresse) {
  return `<button class="bouton bouton-secondaire bouton-petit bouton-icone" type="button" data-action="repos-lancer" data-min="${fourchette.min}" data-max="${fourchette.max}" data-adresse="${echapper(adresse)}">${ICONE_REPOS}Repos ${ecrireFourchette(fourchette)}</button>`;
}

/** Le bouton « Repos 3-6 min » d'un exercice. */
export function boutonRepos(ids, exercice) {
  return htmlBoutonRepos(reposDe(exercice), `#/seance/${ids.bloc}/${ids.semaine}/${ids.jour}`);
}

/** Le même, avec la durée par défaut : pour une séance libre (v23), sans consigne du coach. */
export function boutonReposParDefaut(adresse) {
  return htmlBoutonRepos({ min: reglages.duree, max: reglages.duree }, adresse);
}

const ICONE_REPOS = '<svg class="icone" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 2.5h5"/></svg>';

function lancer(nouveau) {
  repos = { debut: Date.now(), sonne: false, suite: '', serie: null, ...nouveau };
  garderMinuteur();
  annoncer(`Repos de ${ecrireFourchette(repos)}`);
  actualiser();
}

/** Après une série cochée « Faite » : lance le repos (si le réglage est actif). */
export function lancerReposApres({ exercice, serie, suite, adresse }) {
  if (reglages.auto) lancer({ ...reposDe(exercice), suite, adresse, serie });
}

/** Série décochée : on arrête son repos (pas celui d'une autre). */
export function annulerReposDe(serie) {
  if (repos && repos.serie === serie) arreterRepos();
}

export function arreterRepos() {
  repos = null;
  garderMinuteur();
  actualiser();
}

function prolonger() {
  if (!repos) return;
  const ecoulees = (Date.now() - repos.debut) / 1000;
  // Repos déjà fini : 30 s de plus à partir de maintenant
  const min = Math.round(Math.max(repos.min, ecoulees)) + 30;
  repos = { ...repos, min, max: Math.max(repos.max, min), sonne: false };
  garderMinuteur();
  actualiser();
}

/** Met la capsule du bas à jour, puis se rappelle toutes les secondes. */
function actualiser() {
  clearTimeout(minuteur);
  const zone = document.getElementById('repos');
  const ecoulees = repos ? Math.floor((Date.now() - repos.debut) / 1000) : 0;
  if (repos && ecoulees > repos.max + OUBLI) {
    repos = null;
    garderMinuteur();
  }
  zone.hidden = !repos;
  document.body.classList.toggle('avec-repos', Boolean(repos));
  if (!repos) return;

  const reste = repos.min - ecoulees;
  const pret = reste <= 0;
  const depasse = repos.max > repos.min && ecoulees >= repos.max;
  zone.classList.toggle('repos-pret', pret);
  zone.style.setProperty('--part', Math.min(1, ecoulees / repos.min).toFixed(3));
  document.getElementById('repos-temps').textContent = ecrireChrono(pret ? ecoulees : reste);
  const etat = !pret
    ? `Repos ${ecrireFourchette(repos)}`
    : depasse
      ? `${ecrireDuree(repos.max)} dépassées`
      : repos.max > repos.min ? `OK · max ${ecrireDuree(repos.max)}` : 'Repos terminé';
  document.getElementById('repos-etat').textContent = etat;
  document.getElementById('repos-suite').textContent = repos.suite;
  zone.querySelector('.repos-lien').setAttribute('href', repos.adresse || '#/seance');

  if (pret && !repos.sonne) {
    repos.sonne = true;
    garderMinuteur();
    // App rouverte longtemps après la fin : on ne sonne pas dans le vide
    if (ecoulees - repos.min < 5) {
      sonner();
      annoncer('Repos terminé');
    }
  }
  minuteur = setTimeout(actualiser, 1000 - ((Date.now() - repos.debut) % 1000) + 20);
}

/** Dit à VoiceOver le début et la fin du repos (pas chaque seconde). */
function annoncer(texte) {
  document.getElementById('repos-annonce').textContent = texte;
}

/* ==========================================================================
   4. Le son : deux notes douces
   ========================================================================== */

let audio = null;

/**
 * L'iPhone n'autorise un son que s'il a été préparé pendant un appui : à appeler
 * tout de suite dans l'action d'un bouton, avant toute lecture de la base.
 */
export function preparerSon() {
  if (!reglages.son) return;
  const Contexte = window.AudioContext ?? window.webkitAudioContext;
  if (!Contexte) return;
  try {
    // « ambient » : se mélange à la musique au lieu de la couper, et respecte le mode silencieux
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    audio ??= new Contexte();
    audio.resume?.().catch(() => {});
  } catch (erreur) {
    console.warn('Son indisponible :', erreur);
  }
}

function sonner() {
  if (!audio || !reglages.son || audio.state !== 'running') return;
  [[784, 0], [1047, 0.18], [1047, 0.55]].forEach(([frequence, decalage]) => {
    const debut = audio.currentTime + decalage;
    const note = audio.createOscillator();
    const volume = audio.createGain();
    note.frequency.value = frequence;
    volume.gain.setValueAtTime(0.0001, debut);
    volume.gain.exponentialRampToValueAtTime(0.35, debut + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, debut + 0.4);
    note.connect(volume).connect(audio.destination);
    note.start(debut);
    note.stop(debut + 0.42);
  });
}

/* ==========================================================================
   5. L'écran reste allumé pendant une séance en cours
   ========================================================================== */

let ecranVoulu = false;   // vrai sur l'écran d'une séance en cours (voir app.js)
let verrou = null;

export function garderEcranAllume(oui) {
  ecranVoulu = oui && reglages.ecran;
  if (ecranVoulu) demanderVerrou();
  else verrou?.release().catch(() => {});
}

async function demanderVerrou() {
  if (!ecranVoulu || verrou || document.hidden || !navigator.wakeLock) return;
  try {
    const obtenu = await navigator.wakeLock.request('screen');
    verrou = obtenu;
    obtenu.addEventListener('release', () => { if (verrou === obtenu) verrou = null; });
    if (!ecranVoulu) obtenu.release().catch(() => {});   // on a quitté la séance entre-temps
  } catch {
    // Refusé (batterie faible, pas encore d'appui…) : on réessaie au prochain appui
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  demanderVerrou();   // iOS le retire quand on quitte l'app
  actualiser();
});
document.addEventListener('click', demanderVerrou, { capture: true, passive: true });

/* ==========================================================================
   6. Ce que app.js utilise
   ========================================================================== */

/** Au démarrage : réglages, et repos commencé avant la fermeture de l'app. */
export async function demarrerRepos() {
  await chargerReglagesSeance();
  repos = lireMinuteur();
  actualiser();
}

export const boutonsRepos = {
  'repos-lancer': (bouton) => {
    preparerSon();
    lancer({ min: Number(bouton.dataset.min), max: Number(bouton.dataset.max), adresse: bouton.dataset.adresse });
  },
  'repos-plus': () => { preparerSon(); prolonger(); },
  'repos-arreter': arreterRepos,
};

export const changementsRepos = {
  'reglage-seance': changerReglage,
};
