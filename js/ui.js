// FA 4 IT — js/ui.js
// Petites fonctions réutilisées par tous les écrans : affichage, nombres, dates.
// « export » rend une fonction utilisable depuis un autre fichier.

import { icone } from './dessins.js';

/**
 * Rend un texte inoffensif avant de l'insérer dans du HTML.
 * Exemple : un exercice nommé « Squat <pause> » s'afficherait mal sans
 * cette précaution, car < et > ont un sens spécial en HTML.
 */
export function echapper(texte) {
  return String(texte ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

let minuteurMessage = null;
let annulationEnCours = null;   // ce que fait le bouton « Annuler » du message affiché

/**
 * Pose une question dans une petite fenêtre (v23). « contenu » : le HTML des champs, chacun avec
 * un attribut name. Renvoie leurs valeurs ({ date: '2026-12-27', … }), ou null si la personne annule.
 * « autre » : le texte d'un bouton de plus (ex. « Supprimer ») ; la réponse est alors { autre: true }.
 * « annuler » vide : un seul bouton. « alerte » : le bouton qui valide supprime ou remplace quelque chose.
 */
export function demander({ titre, contenu = '', valider = 'Continuer', autre = '', annuler = 'Annuler', alerte = false }) {
  return new Promise((resoudre) => {
    const boite = document.createElement('dialog');
    boite.className = 'boite-dialogue';
    boite.setAttribute('aria-labelledby', 'boite-titre');
    boite.innerHTML = `
      <form method="dialog" class="boite-contenu">
        <h2 id="boite-titre">${echapper(titre)}</h2>
        ${contenu}
        <div class="boite-actions">
          ${annuler ? `<button class="bouton bouton-secondaire" type="button" data-fermer>${echapper(annuler)}</button>` : ''}
          <button class="bouton${alerte ? ' bouton-alerte' : ''}" type="submit">${echapper(valider)}</button>
        </div>
        ${autre ? `<button class="bouton bouton-alerte bouton-petit" type="button" data-autre>${echapper(autre)}</button>` : ''}
      </form>`;
    ponctuationSansCoupure(boite);
    document.body.append(boite);
    const formulaire = boite.querySelector('form');
    let reponse = null;
    boite.querySelector('[data-fermer]')?.addEventListener('click', () => boite.close());
    boite.querySelector('[data-autre]')?.addEventListener('click', () => { reponse = { autre: true }; boite.close(); });
    formulaire.addEventListener('submit', () => { reponse = Object.fromEntries(new FormData(formulaire)); });
    boite.addEventListener('close', () => {
      boite.remove();
      resoudre(reponse);
    });
    boite.showModal();
  });
}

/** « 133,2 kg » → « 133,2 <small>kg</small> » : l'unité en petit à côté d'un grand nombre (v30). Rend du HTML. */
export const petiteUnite = (texte) => echapper(texte).replace(/[ \u00a0\u202f](kg|t|km|m\/s)$/, '\u00a0<small>$1</small>');

const paragraphe = (texte) => (texte ? `<p>${echapper(texte)}</p>` : '');

/** Demande de confirmer (v30). Renvoie true ou false. */
export async function confirmer({ titre, texte = '', valider = 'Continuer', alerte = false }) {
  return (await demander({ titre, contenu: paragraphe(texte), valider, alerte })) !== null;
}

/** Dit quelque chose qu'il faut avoir lu (v30) : une fenêtre et un seul bouton. */
export async function prevenir(titre, texte = '') {
  await demander({ titre, contenu: paragraphe(texte), valider: 'D’accord', annuler: '' });
}

/**
 * Demande une date dans une petite fenêtre (v21). Renvoie « AAAA-MM-JJ »,
 * ou null si la personne annule.
 */
export async function demanderDate({ titre, texte = '', valeur = '', valider = 'Continuer' }) {
  const reponse = await demander({
    titre,
    valider,
    contenu: `
      ${texte ? `<p>${echapper(texte)}</p>` : ''}
      <div class="groupe">
        <label class="etiquette" for="date-demandee">Date</label>
        <input id="date-demandee" class="champ" name="date" type="date" value="${echapper(valeur)}" required>
      </div>`,
  });
  return reponse?.date || null;
}

/**
 * Affiche un court message au-dessus des onglets (ex. « Enregistré »),
 * qui disparaît tout seul au bout de 2,5 secondes.
 * Option « annuler » (v22) : une fonction qui défait l'action ; le message a alors un
 * bouton « Annuler » et reste 7 secondes.
 */
export function afficherMessage(texte, { annuler = null } = {}) {
  const zone = document.getElementById('message');
  document.getElementById('message-texte').textContent = texte;
  document.getElementById('message-annuler').hidden = !annuler;
  annulationEnCours = annuler;
  zone.classList.toggle('avec-annuler', Boolean(annuler));
  zone.classList.add('visible');
  clearTimeout(minuteurMessage);
  minuteurMessage = setTimeout(cacherMessage, annuler ? 7000 : 2500);
}

function cacherMessage() {
  clearTimeout(minuteurMessage);
  annulationEnCours = null;
  document.getElementById('message').classList.remove('visible', 'avec-annuler');
}

/** Bouton « Annuler » du message. */
export async function annulerDerniereAction() {
  const annuler = annulationEnCours;
  cacherMessage();
  await annuler?.();
}

/** Le nom d'une séance, en HTML : il se coupe après « / » plutôt qu'au milieu de « J4 – Deadlift » (v30). */
export function htmlNom(texte) {
  return echapper(texte).replace(/^(J\d+) – /, '$1\u00a0–\u00a0').replaceAll('/', '/<wbr>');
}

/** Écrit le titre de l'écran : le grand, et le petit qui le remplace en haut quand on fait défiler. */
export function ecrireTitre(texte) {
  document.getElementById('titre').innerHTML = htmlNom(texte);
  document.getElementById('titre-compact').textContent = texte;
}

/** Le petit titre apparaît quand le grand est passé derrière le bouton de retour (voir styles.css). */
export function suivreDefilement() {
  const hauteur = document.getElementById('titre').offsetHeight;
  document.getElementById('page').classList.toggle('titre-sorti', window.scrollY > hauteur + 22);
}

/**
 * Pose les boutons de l'écran (v30) : « retour » en haut à gauche, rond et en verre ; les autres en bas,
 * à la place des onglets. Sans bouton de retour, « retourParDefaut » est l'adresse où il mène (facultatif).
 */
export function poserActions(html, { retourParDefaut = '' } = {}) {
  const modele = document.createElement('template');
  modele.innerHTML = html ?? '';
  let retour = modele.content.querySelector('.bouton-retour');
  if (!retour && retourParDefaut) {
    retour = document.createElement('a');
    retour.href = retourParDefaut;
  }
  if (retour) {
    const texte = retour.textContent.trim();
    retour.className = 'bouton-retour rond verre';
    retour.setAttribute('aria-label', texte && texte !== 'Retour' ? `Retour : ${texte}` : 'Retour');
    retour.innerHTML = icone('retour');
  }
  document.getElementById('haut-retour').replaceChildren(...(retour ? [retour] : []));
  document.getElementById('haut').hidden = !retour;
  const actions = document.getElementById('actions');
  actions.replaceChildren(...modele.content.children);
  document.body.classList.toggle('avec-actions', actions.childElementCount > 0);
}

window.addEventListener('scroll', suivreDefilement, { passive: true });

/** Jauge d'avancement (v22). Le texte à côté dit déjà les nombres : elle est muette pour VoiceOver. */
export function jauge(faites, total) {
  return `<span class="jauge" style="--part:${partFaite(faites, total)}" aria-hidden="true"></span>`;
}

/** Part faite, entre 0 et 1 (0 s'il n'y a rien à faire). */
export function partFaite(faites, total) {
  return total > 0 ? Math.min(1, faites / total).toFixed(3) : 0;
}

/**
 * Construit une carte « vide » (un titre et une explication),
 * utilisée quand un écran n'a encore rien à montrer.
 */
export function carteVide(titre, explication) {
  return `
    <section class="carte vide">
      <h2>${echapper(titre)}</h2>
      <p class="texte-secondaire">${echapper(explication)}</p>
    </section>
  `;
}

/**
 * Carte affichée à la place d'un écran quand quelque chose a échoué.
 */
export function carteErreur(erreur) {
  return `
    <section class="alerte" role="alert">
      <strong>Un problème est survenu.</strong><br>
      ${echapper(erreur?.message ?? erreur)}
    </section>
  `;
}

/**
 * Accorde un mot avec un nombre.
 * pluriel(1, 'bloc') → « 1 bloc » ; pluriel(3, 'série faite', 'séries faites') → « 3 séries faites ».
 */
export function pluriel(nombre, mot, motAuPluriel = `${mot}s`) {
  return `${nombre} ${Math.abs(nombre) >= 2 ? motAuPluriel : mot}`;
}

/**
 * Espaces insécables là où une coupure de ligne se verrait (v22) :
 * avant « ; : ! ? » », entre un nombre et « kg », entre « Semaine » et son numéro.
 * Pour l'affichage seulement : jamais pour un texte enregistré ou envoyé au coach.
 */
export function sansCoupure(texte) {
  return String(texte ?? '')
    .replace(/ (?=[;:!?»])/g, '\u00a0')
    .replace(/(\d) (?=kg\b)/g, '$1\u00a0')
    .replace(/(Semaine|début) (?=\d)/g, '$1\u00a0');
}

/**
 * La même chose pour tout un écran déjà affiché (v24) : aucune ligne ne commence par « : » ou « ; ».
 * Les champs de saisie ne sont pas touchés.
 */
export function ponctuationSansCoupure(zone) {
  const textes = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT);
  while (textes.nextNode()) {
    const noeud = textes.currentNode;
    if (!/ [;:!?»]|« /.test(noeud.data) || noeud.parentElement.closest('textarea, select, pre, code')) continue;
    noeud.data = noeud.data.replace(/ (?=[;:!?»])/g, '\u00a0').replaceAll('« ', '«\u00a0');
  }
}

/** Large espace entre deux informations d'une même ligne (v24) : « 8,2 km  45 min  RPE 6 ». */
export const BLANC = '\u2003';

/** Met une majuscule à la première lettre : « accumulation » → « Accumulation ». */
export function majusculeInitiale(texte) {
  const propre = String(texte ?? '');
  return propre.charAt(0).toUpperCase() + propre.slice(1);
}

/* --------------------------------------------------------------------------
   Nombres
   -------------------------------------------------------------------------- */

/** 102.5 → « 102,5 » ; une valeur vide donne un texte vide. */
export function formaterNombre(nombre) {
  if (nombre === null || nombre === undefined || Number.isNaN(nombre)) return '';
  return String(nombre).replace('.', ',');
}

/** 12345 → « 12 345 » (espace fine insécable, comme dans l'app Santé). */
export function formaterMilliers(nombre) {
  return Math.round(nombre).toLocaleString('fr-FR');
}

/** Arrondit au 0,5 le plus proche : 7,3 → 7,5 ; 102,2 → 102. */
export function arrondirAuDemi(nombre) {
  return Math.round(nombre * 2) / 2;
}

/* --------------------------------------------------------------------------
   Dates et tailles
   -------------------------------------------------------------------------- */

/** « 2026-10-26 » → « 26/10/2026 ». */
export function formaterDate(dateIso) {
  if (!dateIso) return '—';
  const [annee, mois, jour] = dateIso.slice(0, 10).split('-');
  return `${jour}/${mois}/${annee}`;
}

/**
 * Texte comparable pour une recherche : sans majuscules, sans accents, tirets réguliers.
 * « Gainage – côté » et « gainage - cote » deviennent identiques.
 */
export function simplifier(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[‐-―−]/g, '-');
}

/** « 2026-11-27 » → date locale (minuit), sans décalage de fuseau. */
export function dateLocale(dateIso) {
  const [annee, mois, jour] = dateIso.slice(0, 10).split('-').map(Number);
  return new Date(annee, mois - 1, jour);
}

/** « 2026-11-16 » → « lun. 16 nov. » ; l'année est ajoutée si ce n'est pas l'année en cours (v22). */
export function formaterDateCourte(dateIso, { avecJour = true } = {}) {
  if (!dateIso) return '—';
  const [annee, mois, jour] = dateIso.slice(0, 10).split('-').map(Number);
  const options = { day: 'numeric', month: 'short' };
  if (avecJour) options.weekday = 'short';
  if (annee !== new Date().getFullYear()) options.year = 'numeric';
  return new Date(annee, mois - 1, jour).toLocaleDateString('fr-FR', options).replaceAll(' ', '\u00a0');   // ne se coupe pas en fin de ligne
}

/** Instant enregistré par l'app → « 21/11/2026 à 00:45 » (heure de l'appareil). */
export function formaterDateHeure(instantIso) {
  if (!instantIso) return '—';
  const instant = new Date(instantIso);
  const date = instant.toLocaleDateString('fr-FR');
  const heure = instant.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return `${date} à ${heure}`;
}

/** 52 345 octets → « 51 Ko ». */
export function formaterTaille(octets) {
  if (octets === null || octets === undefined) return 'inconnu';
  if (octets < 1024) return `${octets} octets`;
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${(octets / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}