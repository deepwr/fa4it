// FA 4 IT — js/activite.js (v23)
// La page « Activité » (#/activite) : tout ce qui n'est pas la force. Ajouter une séance
// libre (libre.js), les pas (pas.js), le résumé de la semaine et les dernières séances.

import { lirePas, lireSeancesLibres } from './db.js';
import { TYPES_LIBRES, aujourdhui, nouvelId } from './modele.js';
import { ecrireDureeSeance, iconeType, ligneSeanceLibre, totauxLibres } from './libre.js';
import { decalerJours, miniBarres, resumePas } from './pas.js';
import {
  BLANC, carteVide, dateLocale, formaterDateCourte, formaterMilliers,
  formaterNombre, pluriel, petiteUnite,
} from './ui.js';

const NB_RECENTES = 6;

/** Le lundi de la semaine d'une date. */
function lundi(dateIso) {
  return decalerJours(dateIso, -((dateLocale(dateIso).getDay() + 6) % 7));
}

/** Les séances libres de cette semaine (du lundi à aujourd'hui, et celles notées pour les jours qui viennent). */
const deCetteSemaine = (libres) => libres.filter(({ date }) => date >= lundi(aujourdhui()));

/** « 2 séances libres cette semaine  8 432 pas hier » : la ligne de la tuile de l'accueil. */
export function texteActivite(libres, pas) {
  const morceaux = [];
  const semaine = deCetteSemaine(libres).length;
  if (semaine > 0) morceaux.push(`${pluriel(semaine, 'séance')} cette semaine`);
  const dernier = pas.at(-1);
  const quand = { [aujourdhui()]: 'aujourd’hui', [decalerJours(aujourdhui(), -1)]: 'hier' }[dernier?.date];
  if (quand) morceaux.push(`${formaterMilliers(dernier.nombre)} pas ${quand}`);
  if (morceaux.length > 0) return morceaux.map((morceau) => morceau.replace(' ', '\u00a0')).join(BLANC);   // une ligne chacun (voir tuile, js/accueil.js)
  return libres.length > 0 ? pluriel(libres.length, 'séance libre', 'séances libres') : 'Séances libres et pas';
}

function carteAjout() {
  // Chaque lien porte déjà l'identifiant de la future séance : elle n'est créée qu'à la première saisie
  const types = Object.entries(TYPES_LIBRES)
    .map(([cle, { libelle }]) => `<a class="choix-type" href="#/libre/${nouvelId()}/${cle}">${iconeType(cle)}<span>${libelle}</span></a>`)
    .join('');
  return `
    <section class="carte carte-large carte-types">
      <h2>Ajouter une séance</h2>
      <div class="grille-types">${types}</div>
      <p class="texte-secondaire">En dehors du programme : ces séances ne comptent ni dans l’e1RM, ni dans les records, ni dans le volume, et ne partent pas chez le coach.</p>
    </section>`;
}

function cartePas(pas) {
  const resume = resumePas(pas);
  if (!resume) {
    return `
      <a class="carte carte-pas" href="#/pas">
        <div class="carte-pas-texte">
          <h2>Pas</h2>
          <p class="texte-secondaire">Reprenez votre nombre de pas de l’app Santé.</p>
        </div>
        <span class="chevron" aria-hidden="true">›</span>
      </a>`;
  }
  const quand = resume.date === aujourdhui() ? 'aujourd’hui' : formaterDateCourte(resume.date);
  return `
    <a class="carte carte-pas" href="#/pas">
      <div class="carte-pas-texte">
        <h2>Pas</h2>
        <strong class="grand-chiffre">${formaterMilliers(resume.nombre)}</strong>
        <span class="texte-secondaire">${quand}</span>
        ${resume.moyenne ? `<span class="texte-secondaire">${formaterMilliers(resume.moyenne)} par jour sur 7 jours</span>` : ''}
      </div>
      ${miniBarres(pas)}
    </a>`;
}

function carteSemaine(libres) {
  const { nombre, duree, distance } = totauxLibres(deCetteSemaine(libres));
  const chiffre = (etiquette, valeur) => `<div><span class="etiquette-chiffre">${etiquette}</span><strong>${petiteUnite(String(valeur))}</strong></div>`;
  return `
    <section class="carte carte-suivi">
      <h2>Cette semaine</h2>
      <div class="chiffres-suivi">
        ${chiffre('Séances libres', nombre)}
        ${chiffre('Durée', duree > 0 ? ecrireDureeSeance(duree) : '–')}
        ${chiffre('Distance', distance > 0 ? `${formaterNombre(Math.round(distance * 10) / 10)}\u00a0km` : '–')}
      </div>
    </section>`;
}

async function ecranActivite() {
  const [libres, pas] = await Promise.all([lireSeancesLibres(), lirePas()]);
  const recentes = libres.length > 0
    ? `
      <section class="carte carte-mois carte-large">
        <h2>Dernières séances</h2>
        <div class="liste-seances">${libres.slice(0, NB_RECENTES).map((seance) => ligneSeanceLibre(seance)).join('')}</div>
        ${libres.length > NB_RECENTES ? '<a class="bouton bouton-secondaire bouton-petit" href="#/historique">Tout l’historique</a>' : ''}
      </section>`
    : carteVide('Aucune séance libre', 'Renforcement, jogging, vélo… Choisissez un type ci-dessus pour noter la première.');
  return {
    titre: 'Activité',
    html: `
      ${carteAjout()}
      ${cartePas(pas)}
      ${libres.length > 0 ? carteSemaine(libres) : ''}
      ${recentes}
    `,
  };
}

export const ecransActivite = {
  activite: { onglet: 'activite', afficher: ecranActivite },
};
