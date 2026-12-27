// FA 4 IT — js/ui.js
// Petites fonctions réutilisées par tous les écrans : affichage, nombres, dates.
// « export » rend une fonction utilisable depuis un autre fichier.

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
 */
export function demander({ titre, contenu, valider = 'Continuer', autre = '' }) {
  return new Promise((resoudre) => {
    const boite = document.createElement('dialog');
    boite.className = 'boite-dialogue';
    boite.innerHTML = `
      <form method="dialog" class="boite-contenu">
        <h2>${echapper(titre)}</h2>
        ${contenu}
        <div class="boite-actions">
          <button class="bouton bouton-secondaire" type="button" data-fermer>Annuler</button>
          <button class="bouton" type="submit">${echapper(valider)}</button>
        </div>
        ${autre ? `<button class="bouton bouton-alerte bouton-petit" type="button" data-autre>${echapper(autre)}</button>` : ''}
      </form>`;
    document.body.append(boite);
    const formulaire = boite.querySelector('form');
    let reponse = null;
    boite.querySelector('[data-fermer]').addEventListener('click', () => boite.close());
    boite.querySelector('[data-autre]')?.addEventListener('click', () => { reponse = { autre: true }; boite.close(); });
    formulaire.addEventListener('submit', () => { reponse = Object.fromEntries(new FormData(formulaire)); });
    boite.addEventListener('close', () => {
      boite.remove();
      resoudre(reponse);
    });
    boite.showModal();
  });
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
 * Affiche un court message en haut de l'écran (ex. « Enregistré »),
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

/**
 * Écrit le titre de l'écran : le grand titre, et le petit entre ⌂ et ☰ qui
 * apparaît quand on fait défiler (v22).
 */
export function ecrireTitre(texte) {
  document.getElementById('titre').textContent = texte;
  document.getElementById('titre-compact').textContent = texte;
}

/**
 * Barre du haut selon le défilement (v22) : un voile dès que le contenu passe dessous,
 * puis le petit titre quand le grand est sorti de l'écran (voir styles.css).
 * À appeler aussi après chaque « scrollTo », pour que les transitions partent du bon état.
 */
export function suivreDefilement() {
  document.body.classList.toggle('contenu-defile', window.scrollY > 6);
  document.body.classList.toggle('titre-sorti', window.scrollY > 44);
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
 * Carte rose affichée à la place d'un écran quand quelque chose a échoué.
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