// FA 4 IT — js/libre.js (v23)
// Les séances libres : renforcement, course à pied, vélo… tout ce qui n'est pas dans le
// programme de force. Un seul écran, #/libre/<séance>, pour les noter et les revoir.
//
// Elles sont rangées à part des blocs (voir db.js) : elles ne comptent ni dans l'e1RM, ni dans
// les records, ni dans le volume, et ne partent jamais dans le Google Sheets du coach.
//
// Une séance neuve s'ouvre à l'adresse #/libre/<identifiant>/<type> : elle n'est enregistrée
// qu'à la première saisie (ou avec « Enregistrer »). Ouvrir l'écran puis revenir ne laisse rien.
// Ensuite tout s'enregistre pendant la frappe, sans redessiner l'écran : le clavier reste ouvert.

import {
  lireBlocs, lireSeanceLibre, lireSeancesLibres, enregistrerSeanceLibre, modifierSeanceLibre, supprimerSeanceLibre,
} from './db.js';
import {
  TYPES_LIBRES, aujourdhui, lireNombre, nomSeanceLibre, nouvelExerciceLibre, nouvelId, nouvelleSeanceLibre,
} from './modele.js';
import { allerA } from './navigation.js';
import { boutonReposParDefaut, ecrireDuree } from './repos.js';
import {
  afficherMessage, carteVide, dateLocale, echapper, ecrireTitre, formaterDateCourte, formaterMilliers, formaterNombre,
  pluriel, sansCoupure, simplifier,
} from './ui.js';

function signalerChangement(cible = null) {
  window.dispatchEvent(new CustomEvent('donnees-modifiees', { detail: { cible } }));
}

/* ==========================================================================
   1. Écrire une séance libre : durée, distance, allure, exercices
   Ces fonctions servent aussi aux pages Activité et Historique, et à l'accueil.
   ========================================================================== */

// Icônes (traits, couleur donnée par le CSS)
const ICONES_TYPES = {
  renforcement: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  course: '<circle cx="15.2" cy="4.4" r="1.7"/><path d="M6.5 10.4l3.4-2.6 3.8 1.3-2.5 4.9 3.5 2.6-.9 4.6M11.2 14l-1.9 3.4-4 .1M13.7 9.1l2.2 2.8 3.1-.3"/>',
  marche: '<circle cx="12.6" cy="4.2" r="1.7"/><path d="M12.3 8.2l-1 5.8 3 2.6 1.1 4.5M11.3 14l-1.5 3.6-2.3 3.2M12.3 8.2l-3.4 2-.9 3.2M12.3 8.2l2.1 3.1 2.8 1.2"/>',
  velo: '<circle cx="5.8" cy="16" r="3.6"/><circle cx="18.2" cy="16" r="3.6"/><path d="M5.8 16l3.6-6.6h5.8L18.2 16M9.4 9.4l3.4 6.6H5.8M12.8 16l2.4-6.6-.9-2.6h2.5M8 7.2h2.8"/>',
  natation: '<circle cx="17" cy="7.6" r="1.9"/><path d="M4.5 12.8l5.7-5.2 4.6 4.9M3 16.6c1.5 0 1.5 1 3 1s1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1"/>',
  mobilite: '<circle cx="12" cy="4.4" r="1.7"/><path d="M4.5 9.6L12 8.2l7.5 1.4M12 8.2v5.4M7.6 20.5l4.4-6.9 4.4 6.9"/>',
  autre: '<circle cx="12" cy="13" r="8"/><path d="M12 13V9M9.5 2.5h5"/>',
};

export function iconeType(type, taille = 24) {
  return `<svg class="icone" width="${taille}" height="${taille}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES_TYPES[type] ?? ICONES_TYPES.autre}</svg>`;
}

const typeDe = (seance) => TYPES_LIBRES[seance.type] ?? TYPES_LIBRES.autre;

/** 2700 → « 45 min » ; 2730 → « 45 min 30 » ; 4200 → « 1 h 10 ». */
export function ecrireDureeSeance(secondes) {
  if (secondes < 3600) return ecrireDuree(Math.round(secondes));
  const minutes = Math.round(secondes / 60);
  const reste = minutes % 60;
  return `${Math.floor(minutes / 60)}\u00a0h${reste > 0 ? `\u00a0${String(reste).padStart(2, '0')}` : ''}`;
}

/** Distance en km → « 8,2 km » ou, pour la natation, « 1 500 m ». */
function ecrireDistance(seance) {
  return typeDe(seance).enMetres
    ? `${formaterMilliers(seance.distance * 1000)}\u00a0m`
    : `${formaterNombre(seance.distance)}\u00a0km`;
}

/** « 5:42 /km », « 24,3 km/h », « 2:05 /100 m » ; texte vide s'il manque la durée ou la distance. */
function ecrireAllure(seance) {
  const { allure } = typeDe(seance);
  if (!allure || !seance.duree || !seance.distance) return '';
  if (allure === 'km/h') return `${formaterNombre(Math.round(seance.distance / (seance.duree / 3600) * 10) / 10)}\u00a0km/h`;
  const [longueur, unite] = allure === 'min/100 m' ? [seance.distance * 10, '100\u00a0m'] : [seance.distance, 'km'];
  const secondes = Math.round(seance.duree / longueur);
  return `${Math.floor(secondes / 60)}:${String(secondes % 60).padStart(2, '0')}\u00a0/${unite}`;
}

/** « 3 × 12 à 60 kg », « 12 · 10 · 8 », « 3 × 45 s » (séries renseignées seulement). */
function ecrireSeries(exercice) {
  const groupes = [];
  for (const { charge, repetitions } of exercice.series) {
    if (repetitions === null) continue;
    const dernier = groupes.at(-1);
    if (dernier && dernier.charge === charge && dernier.repetitions === repetitions) dernier.nombre += 1;
    else groupes.push({ charge, repetitions, nombre: 1 });
  }
  return groupes.map(({ charge, repetitions, nombre }) => {
    const quoi = exercice.unite === 'temps' ? ecrireDuree(Math.round(repetitions)) : formaterNombre(repetitions);
    return `${nombre > 1 ? `${nombre} × ` : ''}${quoi}${charge ? ` à ${formaterNombre(charge)}\u00a0kg` : ''}`;
  }).join(' · ');
}

/** « Gainage : 3 × 45 s » */
function resumeExerciceLibre(exercice) {
  const series = ecrireSeries(exercice);
  return series ? `${exercice.nom} : ${series}` : exercice.nom;
}

/** Ce qui se lit sous le nom : « 8,2 km · 45 min 30 · 5:33 /km · RPE 6 ». */
function detailsSeanceLibre(seance) {
  const type = typeDe(seance);
  return [
    seance.nom ? type.libelle : '',
    type.distance && seance.distance ? ecrireDistance(seance) : '',
    seance.duree ? ecrireDureeSeance(seance.duree) : '',
    ecrireAllure(seance),
    type.exercices && seance.exercices.length > 0 ? pluriel(seance.exercices.length, 'exercice') : '',
    seance.effort ? `RPE\u00a0${formaterNombre(seance.effort)}` : '',
  ].filter(Boolean).map((morceau) => morceau.replaceAll(' ', '\u00a0')).join('\u00a0· ') || 'Sans détail';   // coupures seulement entre deux morceaux
}

/** Une ligne de liste (pages Activité et Historique). « trouves » : les exercices cherchés, à détailler. */
export function ligneSeanceLibre(seance, trouves = []) {
  const date = dateLocale(seance.date);
  return `
    <a class="ligne-seance ligne-libre" href="#/libre/${echapper(seance.id)}">
      <span class="date-seance" aria-hidden="true">
        <span class="date-seance-jour">${date.toLocaleDateString('fr-FR', { weekday: 'short' })}</span>
        <strong>${date.getDate()}</strong>
      </span>
      <span class="ligne-seance-texte">
        <strong class="titre-libre">${iconeType(seance.type, 20)}${echapper(nomSeanceLibre(seance))}</strong>
        <span class="texte-secondaire">${echapper(detailsSeanceLibre(seance))}</span>
        ${trouves.map((exercice) => `<span class="ligne-seance-trouve">${echapper(sansCoupure(resumeExerciceLibre(exercice)))}</span>`).join('')}
        ${seance.notes ? `<span class="ligne-seance-notes">«\u00a0${echapper(seance.notes)}\u00a0»</span>` : ''}
        <span class="visuellement-cache">${date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </span>
      <span class="chevron" aria-hidden="true">›</span>
    </a>
  `;
}

/** Tout ce que la recherche de l'Historique regarde dans une séance libre. */
export function texteDeRecherche(seance) {
  return [seance.nom, typeDe(seance).libelle, seance.notes, ...exercicesVisibles(seance).map((e) => e.nom)].join(' ');
}

/** Les exercices d'une séance (aucun si son type n'en a pas : ils restent gardés, sans être montrés). */
export function exercicesVisibles(seance) {
  return typeDe(seance).exercices ? seance.exercices : [];
}

/** Totaux d'une liste de séances : { nombre, duree (s), distance (km) }. */
export function totauxLibres(seances) {
  return seances.reduce((total, seance) => ({
    nombre: total.nombre + 1,
    duree: total.duree + (seance.duree ?? 0),
    distance: total.distance + (typeDe(seance).distance ? seance.distance ?? 0 : 0),
  }), { nombre: 0, duree: 0, distance: 0 });
}

/* ==========================================================================
   2. L'écran d'une séance
   ========================================================================== */

const EFFORTS = {
  1: 'très facile', 2: 'facile', 3: 'facile', 4: 'modéré', 5: 'modéré',
  6: 'soutenu', 7: 'difficile', 8: 'difficile', 9: 'très difficile', 10: 'maximal',
};

// Proposés tant qu'aucune séance n'en contient (après, ce sont vos derniers exercices)
const EXEMPLES = {
  renforcement: ['Gainage', 'Pompes', 'Tractions', 'Dips', 'Fentes', 'Rowing haltère'],
  mobilite: ['Étirement des hanches', 'Ouverture des épaules', 'Squat profond tenu', 'Chat-vache'],
  autre: ['Gainage', 'Pompes', 'Corde à sauter'],
};

/** Exercice qui se compte plutôt en secondes : gainage, étirements… */
const enSecondes = (nom, type) => type === 'mobilite' || /gainage|planche|chaise|hollow|etirement|suspension|tenu|corde/.test(simplifier(nom));

/** Ce qu'affiche chaque champ de la séance. */
function valeurChamp(seance, nom) {
  switch (nom) {
    case 'duree-min': return seance.duree ? String(Math.floor(seance.duree / 60)) : '';
    case 'duree-s': return seance.duree && seance.duree % 60 ? String(Math.round(seance.duree % 60)) : '';
    case 'distance': return seance.distance === null ? '' : formaterNombre(typeDe(seance).enMetres ? Math.round(seance.distance * 1000) : seance.distance);
    default: return formaterNombre(seance[nom]);
  }
}

/** Une case de nombre, avec son nom écrit dedans (comme les séries de la page Séance). */
function caseNombre(seance, nom, etiquette, { indice = '', mode = 'numeric' } = {}) {
  return `
    <div class="groupe">
      <label class="etiquette" for="libre-${nom}">${etiquette}</label>
      <input id="libre-${nom}" class="champ" type="text" inputmode="${mode}" autocomplete="off" placeholder="${indice}" value="${valeurChamp(seance, nom)}" data-changement="libre-champ" data-nom="${nom}">
    </div>`;
}

function carteMesures(seance) {
  const type = typeDe(seance);
  return `
    <section class="carte carte-exercice">
      <h2>${type.distance ? 'Votre sortie' : 'Durée et effort'}</h2>
      <div class="champs-serie">
        ${caseNombre(seance, 'duree-min', 'Durée (min)', { indice: 'min' })}
        ${type.distance ? caseNombre(seance, 'duree-s', 'Secondes', { indice: 's' }) : ''}
        ${type.distance ? caseNombre(seance, 'distance', type.enMetres ? 'Distance (m)' : 'Distance (km)', type.enMetres ? { indice: 'm' } : { indice: 'km', mode: 'decimal' }) : ''}
        ${caseNombre(seance, 'fc', 'Fréq. card. moy.', { indice: 'bpm' })}
      </div>
      ${type.allure ? `<p class="allure-libre" id="libre-allure" role="status"${ecrireAllure(seance) ? '' : ' hidden'}>${texteAllure(seance)}</p>` : ''}
      <div class="groupe">
        <label class="etiquette" for="libre-effort">Effort ressenti (RPE de la séance)</label>
        <div class="choix">
          <select id="libre-effort" class="champ" data-changement="libre-champ" data-nom="effort">
            <option value="">Non noté</option>
            ${Object.entries(EFFORTS).map(([n, mot]) => `<option value="${n}"${Number(n) === Math.round(seance.effort ?? 0) ? ' selected' : ''}>${n} · ${mot}</option>`).join('')}
          </select>
        </div>
      </div>
    </section>
  `;
}

const texteAllure = (seance) => `${typeDe(seance).allure === 'km/h' ? 'Vitesse' : 'Allure'} moyenne <strong>${ecrireAllure(seance)}</strong>`;

const idSerie = (idExercice, index) => `serie-libre-${idExercice}-${index}`;

function ligneSerieLibre(exercice, serie, index) {
  const temps = exercice.unite === 'temps';
  const n = index + 1;
  const nom = echapper(exercice.nom);
  const champ = (cle, mode, indice, libelle) => `<input class="champ" type="text" inputmode="${mode}" autocomplete="off" placeholder="${indice}" aria-label="${libelle}, série ${n}, ${nom}" value="${formaterNombre(serie[cle])}" data-changement="libre-serie" data-index="${index}" data-champ="${cle}">`;
  return `
    <div class="palier palier-libre" id="${echapper(idSerie(exercice.id, index))}">
      <span class="palier-numero" aria-hidden="true">${n}</span>
      ${champ('charge', 'decimal', '—', 'Charge en kg')}
      <span class="palier-fois" aria-hidden="true">×</span>
      ${champ('repetitions', 'numeric', temps ? 's' : 'rép.', temps ? 'Secondes' : 'Répétitions')}
      <button class="retirer-serie" type="button" data-action="libre-retirer-serie" data-index="${index}" aria-label="Retirer la série ${n}, ${nom}">
        <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </div>`;
}

function carteExerciceLibre(exercice, adresse) {
  const temps = exercice.unite === 'temps';
  return `
    <section class="carte carte-exercice" id="exercice-${echapper(exercice.id)}" data-exercice="${echapper(exercice.id)}">
      <input class="champ champ-nom-exercice" type="text" autocomplete="off" list="exercices-libres" aria-label="Nom de l’exercice" value="${echapper(exercice.nom)}" data-changement="libre-exercice">
      ${exercice.series.length > 0 ? `<p class="palier-legende palier-libre" aria-hidden="true"><span>N°</span><span>Charge (kg)</span><span></span><span>${temps ? 'Secondes' : 'Rép.'}</span><span></span></p>` : ''}
      ${exercice.series.map((serie, index) => ligneSerieLibre(exercice, serie, index)).join('')}
      <div class="rangee">
        <button class="bouton bouton-secondaire bouton-petit" type="button" data-action="libre-ajouter-serie">+ Série</button>
        ${boutonReposParDefaut(adresse)}
        <button class="bouton bouton-secondaire bouton-petit" type="button" data-action="libre-unite">${temps ? 'En répétitions' : 'En secondes'}</button>
        <button class="bouton bouton-alerte bouton-petit" type="button" data-action="libre-retirer-exercice">Retirer</button>
      </div>
    </section>
  `;
}

/**
 * Les exercices à proposer : ceux des séances libres (les derniers d'abord), puis des exemples,
 * puis les accessoires du programme. Un seul nom par exercice, sans ceux déjà dans la séance.
 */
function exercicesConnus(seance, libres, blocs) {
  const deja = new Set(seance.exercices.map((exercice) => simplifier(exercice.nom)));
  const noms = new Map();
  const noter = (nom) => {
    const cle = simplifier(nom);
    if (cle && !deja.has(cle) && !noms.has(cle)) noms.set(cle, nom);
  };
  libres.filter((libre) => libre.type === seance.type).forEach((libre) => libre.exercices.forEach((e) => noter(e.nom)));
  (EXEMPLES[seance.type] ?? []).forEach(noter);
  libres.forEach((libre) => libre.exercices.forEach((e) => noter(e.nom)));
  for (const bloc of blocs) {
    for (const jour of bloc.semaines.flatMap((semaine) => semaine.jours)) {
      jour.exercices.filter((e) => e.mouvement === 'autre').forEach((e) => noter(e.nom));
    }
  }
  return [...noms.values()];
}

function carteAjoutExercice(noms) {
  const puces = noms.slice(0, 6).map((nom) => `<button class="puce-charge" type="button" data-action="libre-ajouter-exercice" data-nom="${echapper(nom)}">+ ${echapper(nom)}</button>`).join('');
  return `
    <section class="carte" id="libre-ajout">
      <h2>Ajouter un exercice</h2>
      <div class="ajout-exercice">
        <input id="libre-nouvel-exercice" class="champ" type="text" list="exercices-libres" autocomplete="off" enterkeyhint="done" placeholder="Nom de l’exercice" aria-label="Nom de l’exercice à ajouter">
        <button class="bouton" type="button" data-action="libre-ajouter-exercice">Ajouter</button>
      </div>
      <div class="puces-charges">${puces}</div>
      <datalist id="exercices-libres">${noms.map((nom) => `<option value="${echapper(nom)}"></option>`).join('')}</datalist>
    </section>
  `;
}

const supprimees = new Set();   // séances supprimées depuis l'ouverture de l'app : jamais recréées par une saisie en retard

async function ecranLibre([id, typeDemande]) {
  const enregistree = id ? await lireSeanceLibre(id) : null;
  const retour = '<a class="bouton bouton-secondaire bouton-retour" href="#/activite">‹ Activité</a>';
  if (!enregistree && (!Object.hasOwn(TYPES_LIBRES, typeDemande ?? '') || supprimees.has(id))) {
    return { titre: 'Séance libre', html: carteVide('Cette séance n’existe plus', 'Elle a été supprimée.'), actions: retour };
  }

  const seance = enregistree ?? nouvelleSeanceLibre(typeDemande, id);
  const type = typeDe(seance);
  const adresse = `#/libre/${seance.id}`;
  const exercices = type.exercices
    ? `
      ${seance.exercices.map((exercice) => carteExerciceLibre(exercice, adresse)).join('')}
      ${carteAjoutExercice(exercicesConnus(seance, await lireSeancesLibres(), await lireBlocs()))}`
    : '';
  const aRefaire = enregistree && seance.date !== aujourdhui() && exercicesVisibles(seance).length > 0;

  return {
    titre: nomSeanceLibre(seance),
    ecranAllume: type.exercices && seance.date === aujourdhui(),
    html: `
      <div class="seance-libre" data-seance-libre="${echapper(seance.id)}" data-type="${echapper(seance.type)}">
        <section class="carte">
          <div class="grille-2 grille-dates">
            <div class="groupe">
              <label class="etiquette" for="libre-type">Type</label>
              <div class="choix">
                <select id="libre-type" class="champ" data-changement="libre-champ" data-nom="type">
                  ${Object.entries(TYPES_LIBRES).map(([cle, { libelle }]) => `<option value="${cle}"${cle === seance.type ? ' selected' : ''}>${libelle}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="groupe">
              <label class="etiquette" for="libre-date">Date</label>
              <input id="libre-date" class="champ" type="date" value="${echapper(seance.date)}" data-changement="libre-champ" data-nom="date">
            </div>
          </div>
          <div class="groupe">
            <label class="etiquette" for="libre-nom">Nom (facultatif)</label>
            <input id="libre-nom" class="champ" type="text" autocomplete="off" placeholder="${type.exercices ? 'Ex. Haut du corps' : 'Ex. Sortie longue'}" value="${echapper(seance.nom)}" data-changement="libre-champ" data-nom="nom">
          </div>
        </section>
        ${exercices}
        ${carteMesures(seance)}
        <section class="carte">
          <div class="groupe">
            <label class="etiquette" for="libre-notes">Notes</label>
            <textarea id="libre-notes" class="champ" rows="3" placeholder="Sensations, parcours, douleurs…" data-changement="libre-champ" data-nom="notes">${echapper(seance.notes)}</textarea>
          </div>
        </section>
        ${enregistree ? `
          <div class="rangee zone-danger">
            ${aRefaire ? '<button class="bouton bouton-secondaire" type="button" data-action="libre-refaire">Refaire aujourd’hui</button>' : ''}
            <button class="bouton bouton-alerte" type="button" data-action="libre-supprimer">Supprimer la séance</button>
          </div>` : ''}
      </div>
    `,
    actions: `${retour}<button class="bouton" type="button" data-action="libre-enregistrer">${enregistree ? 'Terminé' : 'Enregistrer'}</button>`,
  };
}

/* ==========================================================================
   3. Enregistrer ce qui est saisi
   ========================================================================== */

/** La séance de l'écran où se trouve cet élément : { id, type }. */
function seanceDe(element) {
  const { seanceLibre: id, type } = element.closest('[data-seance-libre]').dataset;
  return { id, type };
}

const seanceAffichee = () => seanceDe(document.querySelector('[data-seance-libre] > *'));

/** Modifie la séance ; la crée si c'est la première saisie. Renvoie la séance enregistrée. */
async function modifier({ id, type }, modification) {
  const { seance, nouvelle } = await modifierSeanceLibre(id, modification, {
    creer: supprimees.has(id) ? null : () => nouvelleSeanceLibre(type, id),
  });
  if (nouvelle) afficherMessage('Séance ajoutée ✓');
  return seance;
}

function trouverExercice(seance, idExercice) {
  const exercice = seance.exercices.find((e) => e.id === idExercice);
  if (!exercice) throw new Error('Cet exercice n’existe plus.');
  return exercice;
}

/** Texte d'une case de nombre → nombre positif, null si vide, undefined si illisible. */
function lirePositif(texte) {
  if (texte.trim() === '') return null;
  const nombre = lireNombre(texte.replace(/\s/g, ''));
  return nombre === null || nombre < 0 ? undefined : nombre;
}

// Ce que chaque champ change dans la séance (« valeur » : le texte du champ, ou le nombre lu)
const CHAMPS_TEXTE = {
  nom: (seance, valeur) => { seance.nom = valeur.trim(); },
  notes: (seance, valeur) => { seance.notes = valeur.trim(); },
  type: (seance, valeur) => { seance.type = valeur; },
  date: (seance, valeur) => { if (valeur) seance.date = valeur; },   // une séance a toujours une date
  effort: (seance, valeur) => { seance.effort = valeur ? Number(valeur) : null; },
};
const CHAMPS_NOMBRE = {
  // « 45 » garde les secondes déjà notées ; « 45,5 » vaut 45 min 30
  'duree-min': (seance, n) => {
    const secondes = Number.isInteger(n ?? 0) ? (seance.duree ?? 0) % 60 : 0;
    seance.duree = Math.round((n ?? 0) * 60) + secondes || null;
  },
  'duree-s': (seance, n) => { seance.duree = Math.floor((seance.duree ?? 0) / 60) * 60 + Math.round(n ?? 0) || null; },
  distance: (seance, n) => { seance.distance = n ? (typeDe(seance).enMetres ? n / 1000 : n) : null; },
  fc: (seance, n) => { seance.fc = n ? Math.round(n) : null; },
};

/** Un champ de la séance (type, date, durée…). « enFrappe » : la personne écrit encore, on ne touche pas au champ. */
async function saisirChamp(champ, { enFrappe = false } = {}) {
  const { nom } = champ.dataset;
  const nombre = CHAMPS_NOMBRE[nom] ? lirePositif(champ.value) : null;
  if (nombre === undefined && enFrappe) return;
  const seance = await modifier(seanceDe(champ), (s) => {
    if (CHAMPS_TEXTE[nom]) CHAMPS_TEXTE[nom](s, champ.value);
    else if (nombre !== undefined) CHAMPS_NOMBRE[nom](s, nombre);
  });
  if (nom === 'type') { signalerChangement(); return; }   // d'autres champs à montrer
  if (nom === 'nom') ecrireTitre(nomSeanceLibre(seance));
  if (nom === 'date' && !champ.value) champ.value = seance.date;

  const allure = document.getElementById('libre-allure');
  if (allure) {
    allure.hidden = !ecrireAllure(seance);
    allure.innerHTML = texteAllure(seance);
  }
  if (enFrappe) return;
  // Les cases reprennent la valeur comprise (« 45,5 » min → 45 min et 30 s)
  for (const autre of document.querySelectorAll('.seance-libre [data-changement="libre-champ"]')) {
    if (CHAMPS_NOMBRE[autre.dataset.nom] && (autre === champ || autre !== document.activeElement)) autre.value = valeurChamp(seance, autre.dataset.nom);
  }
  if (nombre === undefined) afficherMessage('Nombre non lisible : valeur précédente gardée');
}

/** Le nom d'un exercice. Vidé, il garde l'ancien. */
async function saisirNomExercice(champ, { enFrappe = false } = {}) {
  const { exercice: idExercice } = champ.closest('[data-exercice]').dataset;
  const nom = champ.value.trim();
  if (!nom && enFrappe) return;
  const seance = await modifier(seanceDe(champ), (s) => {
    if (nom) trouverExercice(s, idExercice).nom = nom;
  });
  if (!enFrappe) champ.value = trouverExercice(seance, idExercice).nom;
}

/** La charge ou les répétitions (ou secondes) d'une série. */
async function saisirSerieLibre(champ, { enFrappe = false } = {}) {
  const { exercice: idExercice } = champ.closest('[data-exercice]').dataset;
  const { index, champ: cle } = champ.dataset;
  const nombre = lirePositif(champ.value);
  if (nombre === undefined && enFrappe) return;
  const seance = await modifier(seanceDe(champ), (s) => {
    const serie = trouverExercice(s, idExercice).series[Number(index)];
    if (serie && nombre !== undefined) serie[cle] = nombre;
  });
  if (!enFrappe) champ.value = formaterNombre(trouverExercice(seance, idExercice).series[Number(index)]?.[cle]);
}

const SAISIES = {
  'libre-champ': saisirChamp,
  'libre-exercice': saisirNomExercice,
  'libre-serie': saisirSerieLibre,
};

// Pendant la frappe, on enregistre après une courte pause : rien n'est perdu si l'app est fermée
// alors que le clavier est encore ouvert (« change » ne part qu'en quittant le champ).
const attentes = new Map();   // champ → minuteur

function oublierAttentes() {
  for (const minuteur of attentes.values()) clearTimeout(minuteur);
  attentes.clear();
}

document.addEventListener('input', ({ target }) => {
  const saisir = SAISIES[target.dataset?.changement];
  if (!saisir || target.matches('select, [type="date"]')) return;
  clearTimeout(attentes.get(target));
  attentes.set(target, setTimeout(() => {
    attentes.delete(target);
    saisir(target, { enFrappe: true }).catch((erreur) => console.error('Séance libre :', erreur));
  }, 500));
});

/** Champ quitté : la même saisie, et le champ montre ce qui a été compris. */
function enQuittant(saisir) {
  return (champ) => {
    clearTimeout(attentes.get(champ));
    attentes.delete(champ);
    return saisir(champ);
  };
}

/* ==========================================================================
   4. Les boutons
   ========================================================================== */

/** Comme un appui sur ‹ : revient à l'écran d'où l'on vient (Activité ou Historique). */
function revenir() {
  document.querySelector('#actions .bouton-retour')?.click();
}

async function enregistrer() {
  document.activeElement?.blur?.();   // le champ en cours s'enregistre d'abord
  await modifier(seanceAffichee(), () => {});
  revenir();
}

/**
 * Ajoute l'exercice choisi (puce) ou tapé. S'il a déjà été fait, il reprend les séries
 * de la dernière fois : il ne reste qu'à changer ce qui diffère.
 */
async function ajouterExerciceLibre(bouton) {
  const saisie = document.getElementById('libre-nouvel-exercice');
  const nom = (bouton.dataset.nom ?? saisie.value).trim();
  if (!nom) { saisie.focus(); return; }
  const cible = seanceDe(bouton);
  const cle = simplifier(nom);
  const precedente = (await lireSeancesLibres())
    .find((seance) => seance.id !== cible.id && seance.exercices.some((e) => simplifier(e.nom) === cle));
  const modele = precedente?.exercices.find((e) => simplifier(e.nom) === cle);

  const nouveau = nouvelExerciceLibre(nom);
  if (modele) {
    nouveau.unite = modele.unite;
    nouveau.series = structuredClone(modele.series);
  }
  await modifier(cible, (seance) => {
    if (!modele && enSecondes(nom, seance.type)) nouveau.unite = 'temps';
    seance.exercices.push(nouveau);
  });
  if (modele) afficherMessage(`Séries reprises du ${formaterDateCourte(precedente.date, { avecJour: false })}`);
  signalerChangement(`exercice-${nouveau.id}`);
}

async function retirerExerciceLibre(bouton) {
  const cible = seanceDe(bouton);
  const { exercice: idExercice } = bouton.closest('[data-exercice]').dataset;
  let retire = null;
  let position = -1;
  await modifier(cible, (seance) => {
    retire = trouverExercice(seance, idExercice);
    position = seance.exercices.indexOf(retire);
    seance.exercices.splice(position, 1);
  });
  afficherMessage(`«\u00a0${retire.nom}\u00a0» retiré`, {
    annuler: async () => {
      await modifier(cible, (seance) => { seance.exercices.splice(position, 0, retire); });
      signalerChangement(`exercice-${retire.id}`);
    },
  });
  signalerChangement();
}

/** Nouvelle série : reprend la charge et les répétitions de la précédente. */
async function ajouterSerieLibre(bouton) {
  const { exercice: idExercice } = bouton.closest('[data-exercice]').dataset;
  const seance = await modifier(seanceDe(bouton), (s) => {
    const { series } = trouverExercice(s, idExercice);
    series.push({ ...(series.at(-1) ?? { charge: null, repetitions: null }) });
  });
  signalerChangement(idSerie(idExercice, trouverExercice(seance, idExercice).series.length - 1));
}

async function retirerSerieLibre(bouton) {
  const cible = seanceDe(bouton);
  const { exercice: idExercice } = bouton.closest('[data-exercice]').dataset;
  const index = Number(bouton.dataset.index);
  let retiree = null;
  await modifier(cible, (seance) => {
    [retiree] = trouverExercice(seance, idExercice).series.splice(index, 1);
  });
  if (retiree && (retiree.charge !== null || retiree.repetitions !== null)) {
    afficherMessage(`Série ${index + 1} retirée`, {
      annuler: async () => {
        await modifier(cible, (seance) => { trouverExercice(seance, idExercice).series.splice(index, 0, retiree); });
        signalerChangement();
      },
    });
  }
  signalerChangement();
}

async function changerUnite(bouton) {
  const { exercice: idExercice } = bouton.closest('[data-exercice]').dataset;
  await modifier(seanceDe(bouton), (seance) => {
    const exercice = trouverExercice(seance, idExercice);
    exercice.unite = exercice.unite === 'temps' ? 'reps' : 'temps';
  });
  signalerChangement();
}

/** Les mêmes exercices et séries, à la date du jour ; durée, effort et notes sont à noter. */
async function refaire(bouton) {
  const modele = await lireSeanceLibre(seanceDe(bouton).id);
  const copie = {
    ...nouvelleSeanceLibre(modele.type),
    nom: modele.nom,
    exercices: modele.exercices.map((exercice) => ({ ...structuredClone(exercice), id: nouvelId() })),
  };
  await enregistrerSeanceLibre(copie);
  afficherMessage('Séance recopiée à aujourd’hui');
  allerA(`#/libre/${copie.id}`);
}

async function supprimer(bouton) {
  const { id } = seanceDe(bouton);
  oublierAttentes();
  const seance = await lireSeanceLibre(id);
  supprimees.add(id);
  await supprimerSeanceLibre(id);
  afficherMessage('Séance supprimée', {
    annuler: async () => {
      supprimees.delete(id);
      await enregistrerSeanceLibre(seance);
      signalerChangement();
    },
  });
  revenir();
}

// Touche « OK » du clavier dans « Nom de l'exercice » : ajoute l'exercice
document.addEventListener('keydown', (evenement) => {
  if (evenement.key !== 'Enter' || evenement.target.id !== 'libre-nouvel-exercice') return;
  evenement.preventDefault();
  document.querySelector('.ajout-exercice .bouton').click();
});

/* ==========================================================================
   5. Ce que app.js utilise
   ========================================================================== */

export const ecransLibre = {
  libre: { onglet: 'activite', afficher: ecranLibre },
};

export const boutonsLibre = {
  'libre-enregistrer': enregistrer,
  'libre-ajouter-exercice': ajouterExerciceLibre,
  'libre-retirer-exercice': retirerExerciceLibre,
  'libre-ajouter-serie': ajouterSerieLibre,
  'libre-retirer-serie': retirerSerieLibre,
  'libre-unite': changerUnite,
  'libre-refaire': refaire,
  'libre-supprimer': supprimer,
};

export const changementsLibre = Object.fromEntries(Object.entries(SAISIES).map(([nom, saisir]) => [nom, enQuittant(saisir)]));
