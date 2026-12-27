// FA 4 IT — js/seance.js
// Le mode séance : choisir la séance, puis saisir chaque série vite.
// Chaque saisie est enregistrée immédiatement.
// Chaque exercice a deux listes de lignes : « echauffement » (ramp-up, la
// dernière ligne étant le last warm-up) et « series » (séries de travail).
// Les boutons et champs indiquent leur liste avec data-liste.
// v24 : la barre chargée de la prochaine série, sous le nom de chaque exercice (disques.js).
// v22 : minuteur de repos (repos.js), repères de la dernière fois (reperes.js), disques à
// charger (disques.js), records battus (records.js) et notes de séance.
//
// Adresses utilisées :
//   #/seance                            liste des séances (prochaine, à venir, faites)
//   #/seance/<bloc>/<semaine>/<jour>    saisie d'une séance

import { carteRappelSauvegarde } from './sauvegarde.js';
import { lireBlocs, lireBloc, modifierBloc, lireReglage, ecrireReglage } from './db.js';
import { MOUVEMENTS, lireNombre, nouvelleSerie, aujourdhui } from './modele.js';
import {
  BLANC, echapper, carteVide, afficherMessage, pluriel, formaterDateCourte, formaterDateHeure,
  formaterNombre, arrondirAuDemi, jauge, partFaite, sansCoupure,
} from './ui.js';
import { calculerE1rm, seriesDuJour, htmlResultats, compteDansE1rm } from './e1rm.js';
import { proposerRampUp } from './echauffement.js';
import { proposerEnvoiApresSeance } from './sheets.js';
import { indexDesVitesses, ligneVitesseSeance, aUneVideo } from './vitesse.js';
import { allerA } from './navigation.js';
import {
  annulerReposDe, arreterRepos, boutonRepos, chargerReglagesSeance, lancerReposApres, preparerSon,
} from './repos.js';
import { attendUneCharge, htmlReperes, indexDesExercices, reperesExercice } from './reperes.js';
import { formaterTonnage, recordsAvant, recordsDeLaSeance, tonnage } from './records.js';
import { htmlDemiBarre, lignesNommees, lireReglagesBarre, ouvrirDisques, prochaineCharge, surBarre } from './disques.js';

/* ==========================================================================
   1. Règles de saisie
   ========================================================================== */

// Comment lire chaque valeur tapée (texte → nombre propre).
const LECTURE = {
  charge: (brut) => {
    const nombre = lireNombre(brut);
    return nombre === null ? null : Math.max(0, nombre);                            // aucun arrondi
  },
  repetitions: (brut) => {
    const nombre = lireNombre(brut);
    return nombre === null ? null : Math.min(50, Math.max(0, Math.round(nombre)));  // nombre entier
  },
  rpe: (brut) => {
    const nombre = lireNombre(brut);
    return nombre === null ? null : Math.min(10, Math.max(1, arrondirAuDemi(nombre))); // pas de 0,5
  },
  vitesse: (brut) => {
    const nombre = lireNombre(brut);
    return nombre === null ? null : Math.min(5, Math.max(0, Math.round(nombre * 100) / 100)); // 2 décimales
  },
};

// Boutons − et + : de combien on avance, et dans quelles limites.
const PAS = {
  repetitions: { pas: 1, min: 0, max: 50 },
  rpe: { pas: 0.5, min: 1, max: 10 },
};

/* ==========================================================================
   2. Petits outils
   ========================================================================== */

function adresseSeance(idBloc, idSemaine, idJour) {
  return `#/seance/${idBloc}/${idSemaine}/${idJour}`;
}

function signalerChangement(cible = null) {
  window.dispatchEvent(new CustomEvent('donnees-modifiees', { detail: { cible } }));
}

function aUneValeur(valeur) {
  return valeur !== null && valeur !== undefined;
}

/** Retrouve la semaine, le jour et l'exercice dans un bloc (ou lance une erreur claire). */
function trouver(bloc, idSemaine, idJour, idExercice) {
  const semaine = bloc.semaines.find((s) => s.id === idSemaine);
  if (!semaine) throw new Error('Cette semaine n’existe plus.');
  const jour = semaine.jours.find((j) => j.id === idJour);
  if (!jour) throw new Error('Cette séance n’existe plus.');
  const exercice = idExercice ? jour.exercices.find((e) => e.id === idExercice) : null;
  if (idExercice && !exercice) throw new Error('Cet exercice n’existe plus.');
  return { semaine, jour, exercice };
}

/** Ajoute les lignes de séries manquantes d'après la prescription. Renvoie true si quelque chose a changé. */
function completerSeries(exercice) {
  const voulues = exercice.prescription.nbSeries ?? 0;
  let ajout = false;
  while (exercice.series.length < voulues) {
    exercice.series.push(nouvelleSerie(exercice.prescription.repetitions));
    ajout = true;
  }
  return ajout;
}

/** Nombre de séries faites et prévues pour un jour. */
export function avancement(jour) {
  let faites = 0;
  let total = 0;
  for (const exercice of jour.exercices) {
    faites += exercice.series.filter((serie) => serie.faite).length;
    total += Math.max(exercice.series.length, exercice.prescription.nbSeries ?? 0);
  }
  return { faites, total };
}

/** Les alertes d'une série : charge max dépassée, RPE au-dessus de la cible, reps de la vidéo ≠ reps notées. */
function alertesSerie(serie, prescription, liste = 'series') {
  const messages = [];
  // Charge et RPE : séries de travail seulement (un échauffement n'a pas de cible)
  if (liste === 'series' && aUneValeur(serie.charge) && aUneValeur(prescription.chargeMax) && serie.charge > prescription.chargeMax) {
    messages.push(`Charge max dépassée (${formaterNombre(serie.charge)} kg > ${formaterNombre(prescription.chargeMax)} kg)`);
  }
  if (liste === 'series' && aUneValeur(serie.rpe) && aUneValeur(prescription.rpeCible) && serie.rpe > prescription.rpeCible) {
    messages.push(`RPE au-dessus de la cible (${formaterNombre(serie.rpe)} > ${formaterNombre(prescription.rpeCible)})`);
  }
  // Mesure vidéo : un nombre de reps différent de celui noté est signalé, jamais corrigé
  const trouvees = serie.vbt?.reps?.length;
  if (trouvees && aUneValeur(serie.repetitions) && trouvees !== serie.repetitions) {
    messages.push(`Vidéo : ${pluriel(trouvees, 'rep trouvée', 'reps trouvées')} pour ${pluriel(serie.repetitions, 'notée', 'notées')}`);
  }
  return messages;
}

/**
 * Mesure vidéo d'une ligne :
 * - pas encore filmée : bouton « Vidéo » dans l'en-tête (Squat, Bench, Deadlift et variantes) ;
 * - filmée, ou vitesse comparable à charge égale : UNE ligne qui ouvre le détail de la série
 *   (barres des reps, perte de vitesse, comparaison, « Remesurer en vidéo ») — voir vitesse.js.
 * Renvoie les deux morceaux : { bouton, ligne } (v22 : le bouton est à côté de « À faire »).
 */
function zoneVideo(ids, exercice, serie, index, liste = 'series', vitesses = null) {
  const ligne = vitesses ? ligneVitesseSeance(vitesses, ids, liste, index, serie) : '';
  if (exercice.mouvement === 'autre' || aUneVideo(serie)) return { bouton: '', ligne };
  const adresse = `#/vbt/${ids.bloc}/${ids.semaine}/${ids.jour}/${ids.exercice}/${liste}/${index}`;
  const quoi = liste === 'series' ? `la série ${index + 1}` : 'le last warm-up';
  const bouton = `<a class="bouton-video" href="${echapper(adresse)}" aria-label="Mesurer ${quoi} en vidéo">${ICONE_VIDEO}Vidéo</a>`;
  return { bouton, ligne };
}

const ICONE_VIDEO = '<svg class="icone" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="13" height="12" rx="3"/><path d="M15.5 10.5l6-3.5v10l-6-3.5"/></svg>';

/** « 4 × 5 @ RPE 7  max 112,5 kg » (séparés par BLANC) */
export function resumePrescription(prescription) {
  const morceaux = [`${formaterNombre(prescription.nbSeries) || '?'} × ${formaterNombre(prescription.repetitions) || '?'}`];
  if (aUneValeur(prescription.rpeCible)) morceaux[0] += ` @ RPE ${formaterNombre(prescription.rpeCible)}`;
  if (aUneValeur(prescription.chargeMax)) morceaux.push(`max ${formaterNombre(prescription.chargeMax)} kg`);
  return morceaux.join(BLANC);
}

/** Attributs data-… qui disent à quelle ligne (liste et numéro) appartient un champ ou un bouton. */
function attributsSerie(ids, index, liste = 'series') {
  return `data-bloc="${echapper(ids.bloc)}" data-semaine="${echapper(ids.semaine)}" data-jour="${echapper(ids.jour)}" data-exercice="${echapper(ids.exercice)}" data-liste="${liste}" data-serie="${index}"`;
}

function idLigne(idExercice, index, liste = 'series') {
  return `${liste === 'series' ? 'serie' : 'echauffement'}-${idExercice}-${index}`;
}

/** Les lignes d'une liste de l'exercice (« series » ou « echauffement », créée si absente). */
function lignesDe(exercice, liste) {
  if (liste === 'echauffement') {
    exercice.echauffement ??= [];   // exercices enregistrés avant l'ajout des échauffements
    return exercice.echauffement;
  }
  return exercice.series;
}

/* ==========================================================================
   3. Liste des séances (#/seance)
   ========================================================================== */

function carteSeance(bloc, { semaine, jour }, prochaine = false) {
  const { faites, total } = avancement(jour);
  const envoyee = jour.envoiSheets ? ', envoyée au Sheets' : (jour.repriseSheets ? ', reprise du Sheets' : '');
  const etat = jour.dateRealisee || faites > 0
    ? `${jour.dateRealisee ? '' : 'En cours, '}${faites}/${total} séries${envoyee}`
    : echapper(jour.exercices.map((exercice) => exercice.nom).join(', ')) || 'Aucun exercice';
  const date = jour.dateRealisee ?? jour.datePrevue;
  return `
    <a class="carte carte-lien${prochaine ? ' carte-prochaine' : ''}" href="${adresseSeance(bloc.id, semaine.id, jour.id)}">
      <span class="carte-lien-texte">
        <strong class="carte-titre">${echapper(jour.nom)}</strong>
        <span class="texte-secondaire">${etat}</span>
        ${prochaine && faites > 0 ? jauge(faites, total) : ''}
      </span>
      <span class="carte-lien-quand">
        ${date ? `<span>${formaterDateCourte(date)}</span>` : ''}
        <span>Semaine ${formaterNombre(semaine.numero)}</span>
      </span>
    </a>
  `;
}

async function ecranListe() {
  const blocs = await lireBlocs();
  if (blocs.length === 0) {
    return {
      titre: 'Séance',
      html: carteVide('Aucun programme', 'Créez un bloc dans la page Programme, ou chargez l’exemple depuis la page Sauvegarde.'),
    };
  }

  // Bloc choisi (par défaut : celui qui commence le plus récemment)
  const idChoisi = await lireReglage('blocSeance');
  const bloc = blocs.find((b) => b.id === idChoisi) ?? blocs[0];
  const choixBloc = blocs.length > 1
    ? `
      <div class="choix choix-bloc">
        <select id="bloc-seance" class="champ" data-changement="choisir-bloc-seance" aria-label="Bloc">
          ${blocs.map((b) => `<option value="${echapper(b.id)}"${b.id === bloc.id ? ' selected' : ''}>${echapper(b.nom)}</option>`).join('')}
        </select>
      </div>
    `
    : '';

  // Tous les jours du bloc, dans l'ordre du programme
  const jours = bloc.semaines.flatMap((semaine) => semaine.jours.map((jour) => ({ semaine, jour })));
  const aFaire = jours.filter(({ jour }) => !jour.dateRealisee);
  const faits = jours
    .filter(({ jour }) => jour.dateRealisee)
    .sort((a, b) => b.jour.dateRealisee.localeCompare(a.jour.dateRealisee))
    .slice(0, 6);
  const [prochaine, ...suivantes] = aFaire;

  const html = `
    ${await carteRappelSauvegarde()}
    ${choixBloc}
    ${prochaine
      ? `<h2 class="titre-section">Prochaine séance</h2>${carteSeance(bloc, prochaine, true)}`
      : carteVide('Tout est fait', 'Toutes les séances de ce bloc sont réalisées.')}
    ${suivantes.length > 0
      ? `<h2 class="titre-section">Ensuite</h2><div class="liste-cartes">${suivantes.slice(0, 6).map((j) => carteSeance(bloc, j)).join('')}</div>`
      : ''}
    ${faits.length > 0
      ? `<h2 class="titre-section">Déjà faites</h2><div class="liste-cartes">${faits.map((j) => carteSeance(bloc, j)).join('')}</div>`
      : ''}
  `;

  return {
    titre: 'Séance',
    html,
    actions: prochaine
      ? `<a class="bouton" href="${adresseSeance(bloc.id, prochaine.semaine.id, prochaine.jour.id)}">Commencer la séance</a>`
      : '',
  };
}

/* ==========================================================================
   4. Saisie d'une séance (#/seance/<bloc>/<semaine>/<jour>)
   ========================================================================== */

let compteurChamps = 0;

/** Champ − valeur + (répétitions, RPE). */
function champPasAPas({ ids, index, liste = 'series', champ, etiquette, valeur, depart, enAlerte }) {
  const idHtml = `saisie-${++compteurChamps}`;
  const attributs = attributsSerie(ids, index, liste);
  const nom = etiquette.toLowerCase();
  return `
    <div class="groupe">
      <label class="etiquette" for="${idHtml}">${etiquette}</label>
      <div class="pas-a-pas">
        <button class="bouton bouton-secondaire pas-bouton" type="button" data-action="pas-serie" data-sens="-1" data-champ="${champ}" data-saisie="${idHtml}" data-depart="${formaterNombre(depart)}" aria-label="Diminuer ${nom}, série ${index + 1}">−</button>
        <input id="${idHtml}" class="champ${enAlerte ? ' en-alerte' : ''}" type="text" inputmode="decimal" autocomplete="off" value="${formaterNombre(valeur)}" data-changement="saisir-serie" data-champ="${champ}" ${attributs}>
        <button class="bouton bouton-secondaire pas-bouton" type="button" data-action="pas-serie" data-sens="1" data-champ="${champ}" data-saisie="${idHtml}" data-depart="${formaterNombre(depart)}" aria-label="Augmenter ${nom}, série ${index + 1}">+</button>
      </div>
    </div>
  `;
}

/** Champ simple (charge, vitesse). */
function champSimple({ ids, index, liste = 'series', champ, etiquette, valeur, indice, enAlerte }) {
  const idHtml = `saisie-${++compteurChamps}`;
  return `
    <div class="groupe">
      <label class="etiquette" for="${idHtml}">${etiquette}</label>
      <input id="${idHtml}" class="champ${enAlerte ? ' en-alerte' : ''}" type="text" inputmode="decimal" autocomplete="off" placeholder="${indice}" value="${formaterNombre(valeur)}" data-changement="saisir-serie" data-champ="${champ}" ${attributsSerie(ids, index, liste)}>
    </div>
  `;
}

function ligneSerie(ids, exercice, serie, index, vitesses, record = '') {
  const prescription = exercice.prescription;
  const alertes = alertesSerie(serie, prescription);
  const chargeEnAlerte = alertes.some((m) => m.startsWith('Charge'));
  const rpeEnAlerte = alertes.some((m) => m.startsWith('RPE'));
  const video = zoneVideo(ids, exercice, serie, index, 'series', vitesses);
  return `
    <div class="serie${serie.faite ? ' faite' : ''}" id="${echapper(idLigne(exercice.id, index))}">
      <div class="serie-entete">
        <span class="serie-numero">Série ${index + 1}</span>
        ${video.bouton}
        <button class="bascule-faite" type="button" data-action="basculer-faite" ${attributsSerie(ids, index)} aria-pressed="${serie.faite}">${serie.faite ? '✓ Faite' : 'À faire'}</button>
      </div>
      <div class="champs-serie">
        ${champSimple({ ids, index, champ: 'charge', etiquette: 'Charge (kg)', valeur: serie.charge, indice: 'kg', enAlerte: chargeEnAlerte })}
        ${champPasAPas({ ids, index, champ: 'repetitions', etiquette: 'Répétitions', valeur: serie.repetitions, depart: prescription.repetitions ?? 5 })}
        ${champPasAPas({ ids, index, champ: 'rpe', etiquette: 'RPE', valeur: serie.rpe, depart: prescription.rpeCible ?? 8, enAlerte: rpeEnAlerte })}
        ${champSimple({ ids, index, champ: 'vitesse', etiquette: 'Vitesse moy. (m/s)', valeur: serie.vitesse, indice: 'm/s' })}
      </div>
      ${video.ligne}
      <p class="serie-record"${record ? '' : ' hidden'}>${ICONE_RECORD}<span>${record}</span></p>
      <p class="alerte serie-alerte" role="status"${alertes.length > 0 ? '' : ' hidden'}>${alertes.join('\n')}</p>
    </div>
  `;
}

const ICONE_RECORD = '<svg class="icone" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8 20h8"/></svg>';

/**
 * Une ligne d'échauffement.
 * Paliers intermédiaires : une seule ligne compacte (charge × répétitions, case faite).
 * Last warm-up : carte complète avec RPE et vitesse moyenne.
 */
function ligneEchauffement(ids, exercice, serie, index, total, vitesses) {
  const liste = 'echauffement';
  const attributs = attributsSerie(ids, index, liste);
  const idHtml = echapper(idLigne(exercice.id, index, liste));

  if (index < total - 1) {
    return `
      <div class="palier${serie.faite ? ' faite' : ''}" id="${idHtml}">
        <span class="palier-numero" aria-hidden="true">${index + 1}</span>
        <input class="champ" type="text" inputmode="decimal" autocomplete="off" placeholder="kg" aria-label="Charge du palier ${index + 1} (kg)" value="${formaterNombre(serie.charge)}" data-changement="saisir-serie" data-champ="charge" ${attributs}>
        <span class="palier-fois" aria-hidden="true">×</span>
        <input class="champ" type="text" inputmode="numeric" autocomplete="off" placeholder="rép." aria-label="Répétitions du palier ${index + 1}" value="${formaterNombre(serie.repetitions)}" data-changement="saisir-serie" data-champ="repetitions" ${attributs}>
        <button class="bascule-faite bascule-compacte" type="button" data-action="basculer-faite" ${attributs} aria-pressed="${serie.faite}" aria-label="Palier ${index + 1} fait">✓</button>
      </div>
    `;
  }

  const alertes = alertesSerie(serie, exercice.prescription, liste);
  const video = zoneVideo(ids, exercice, serie, index, liste, vitesses);
  return `
    <div class="serie serie-echauffement${serie.faite ? ' faite' : ''}" id="${idHtml}">
      <div class="serie-entete">
        <span class="serie-numero">Last warm-up</span>
        ${video.bouton}
        <button class="bascule-faite" type="button" data-action="basculer-faite" ${attributs} aria-pressed="${serie.faite}">${serie.faite ? '✓ Faite' : 'À faire'}</button>
      </div>
      <div class="champs-serie">
        ${champSimple({ ids, index, liste, champ: 'charge', etiquette: 'Charge (kg)', valeur: serie.charge, indice: 'kg' })}
        ${champPasAPas({ ids, index, liste, champ: 'repetitions', etiquette: 'Répétitions', valeur: serie.repetitions, depart: 1 })}
        ${champPasAPas({ ids, index, liste, champ: 'rpe', etiquette: 'RPE', valeur: serie.rpe, depart: 6 })}
        ${champSimple({ ids, index, liste, champ: 'vitesse', etiquette: 'Vitesse moy. (m/s)', valeur: serie.vitesse, indice: 'm/s' })}
      </div>
      ${video.ligne}
      <p class="alerte serie-alerte" role="status"${alertes.length > 0 ? '' : ' hidden'}>${alertes.join('\n')}</p>
    </div>
  `;
}

/** « 6 paliers, last warm-up 137,5 kg × 1 » */
function resumeEchauffement(lignes) {
  const dernier = lignes.at(-1);
  return `${pluriel(lignes.length, 'palier')}, last warm-up ${formaterNombre(dernier.charge) || '?'} kg × ${formaterNombre(dernier.repetitions) || '?'}`;
}

/**
 * Partie « Échauffement » d'un exercice (Squat, Bench ou Deadlift, variantes comprises).
 * Sans échauffement : un bouton pour proposer un ramp-up. Ouverte tant qu'un palier reste à faire.
 */
function sectionEchauffement(ids, exercice, vitesses) {
  if (exercice.mouvement === 'autre') return '';
  const lignes = exercice.echauffement ?? [];
  const attributs = attributsSerie(ids, lignes.length, 'echauffement');
  if (lignes.length === 0) {
    return `
      <div class="rangee">
        <button class="bouton bouton-secondaire bouton-petit" type="button" data-action="proposer-ramp-up" ${attributs}>Proposer un ramp-up</button>
        <button class="bouton bouton-secondaire bouton-petit" type="button" data-action="ajouter-serie" ${attributs}>+ Palier</button>
      </div>
    `;
  }
  const ouvert = lignes.some((serie) => !serie.faite);
  return `
    <details class="echauffement" id="echauffement-${echapper(exercice.id)}"${ouvert ? ' open' : ''}>
      <summary><span><strong>Échauffement</strong><br><span class="texte-secondaire" id="resume-echauffement-${echapper(exercice.id)}">${resumeEchauffement(lignes)}</span></span></summary>
      ${lignes.length > 1 ? '<p class="palier-legende" aria-hidden="true"><span>N°</span><span>Charge (kg)</span><span></span><span>Rép.</span><span>Fait</span></p>' : ''}
      ${lignes.map((serie, index) => ligneEchauffement(ids, exercice, serie, index, lignes.length, vitesses)).join('')}
      <div class="rangee">
        <button class="bouton bouton-secondaire bouton-petit" type="button" data-action="ajouter-serie" ${attributs}>+ Palier</button>
        <button class="bouton bouton-alerte bouton-petit" type="button" data-action="retirer-serie" ${attributsSerie(ids, lignes.length - 1, 'echauffement')} aria-label="Retirer le dernier palier">− Palier</button>
      </div>
    </details>
  `;
}

function carteExerciceSeance(idsJour, exercice, { vitesses, reperes, records }) {
  const ids = { ...idsJour, exercice: exercice.id };
  const lignes = exercice.series
    .map((serie, index) => ligneSerie(ids, exercice, serie, index, vitesses, records.get(`${exercice.id}:${index}`)))
    .join('');
  const competition = compteDansE1rm(exercice) ? ', format compétition' : '';
  return `
    <section class="carte carte-exercice" id="exercice-${echapper(exercice.id)}">
      <div class="entete-exercice">
        <h2>${echapper(exercice.nom)}</h2>
        <p class="prescription">${resumePrescription(exercice.prescription).split(BLANC).map((morceau) => `<span>${morceau}</span>`).join('')}</p>
        <p class="texte-secondaire">${MOUVEMENTS[exercice.mouvement] ?? 'Autre'}${competition}</p>
        ${exercice.consignes ? `<p class="consignes">${echapper(exercice.consignes.split(' · ').join('\n'))}</p>` : ''}
        ${exercice.noteSheets ? `<p class="note-sheets">Noté dans le Sheets : « ${echapper(exercice.noteSheets)} »</p>` : ''}
      </div>
      ${surBarre(exercice) ? `<button class="bouton-disques" id="disques-${echapper(exercice.id)}" type="button" data-action="ouvrir-disques" ${attributsSerie(ids, 0)}>${contenuDisques(exercice)}</button>` : ''}
      ${htmlReperes(reperes, exercice, attributsSerie(ids, 0))}
      ${sectionEchauffement(ids, exercice, vitesses)}
      ${lignes || '<p class="texte-secondaire">Aucune série prévue.</p>'}
      <div class="rangee">
        <button class="bouton bouton-secondaire bouton-petit" type="button" data-action="ajouter-serie" ${attributsSerie(ids, exercice.series.length)}>+ Série</button>
        ${boutonRepos(ids, exercice)}
        <button class="bouton bouton-alerte bouton-petit" type="button" data-action="retirer-serie" ${attributsSerie(ids, exercice.series.length - 1)}${exercice.series.length === 0 ? ' disabled' : ''} aria-label="Retirer la dernière série">− Série</button>
      </div>
    </section>
  `;
}

// Pour dessiner la barre de la prochaine série sans tout relire : les disques disponibles,
// et la charge estimée de chaque exercice de la séance affichée.
let reglagesBarre = null;
const estimations = new Map();

/** La demi-barre de la prochaine série, dans le bouton « Disques ». */
function contenuDisques(exercice) {
  return `<span class="visuellement-cache">Disques à charger, ${echapper(exercice.nom)} : </span>${htmlDemiBarre(prochaineCharge(exercice, estimations.get(exercice.id) ?? null), reglagesBarre)}`;
}

function actualiserDisques(jour) {
  for (const exercice of jour.exercices) {
    const bouton = document.getElementById(`disques-${exercice.id}`);
    if (bouton) bouton.innerHTML = contenuDisques(exercice);
  }
}

// Records d'avant la séance affichée : une série cochée leur est comparée sans relire tous les blocs.
let recordsPrecedents = null;

async function ecranSaisie([idBloc, idSemaine, idJour]) {
  let bloc = await lireBloc(idBloc);
  if (!bloc) throw new Error('Ce bloc n’existe plus.');
  let { semaine, jour } = trouver(bloc, idSemaine, idJour);

  // Première ouverture : on crée les lignes de séries d'après la prescription
  // (répétitions déjà remplies).
  if (jour.exercices.some((exercice) => exercice.series.length < (exercice.prescription.nbSeries ?? 0))) {
    bloc = await modifierBloc(idBloc, (b) => {
      const trouve = trouver(b, idSemaine, idJour);
      trouve.jour.exercices.forEach(completerSeries);
      return b;
    });
    ({ semaine, jour } = trouver(bloc, idSemaine, idJour));
  }

  const ids = { bloc: bloc.id, semaine: semaine.id, jour: jour.id };
  const { faites, total } = avancement(jour);
  // Tous les blocs : vitesses à charge égale, dernière fois de chaque exercice, records à battre
  const blocs = await lireBlocs();
  const vitesses = indexDesVitesses(blocs);
  const dejaFaits = indexDesExercices(blocs);
  recordsPrecedents = recordsAvant(blocs, jour);
  const records = recordsDeLaSeance(jour, recordsPrecedents);
  await chargerReglagesSeance();
  reglagesBarre = await lireReglagesBarre();
  estimations.clear();
  const quand = [sansCoupure(`Semaine ${formaterNombre(semaine.numero)}`)];
  if (jour.datePrevue) quand.push(formaterDateCourte(jour.datePrevue));
  const exercices = jour.exercices.length > 0
    ? jour.exercices.map((exercice) => {
      const reperes = reperesExercice(dejaFaits, jour, exercice);
      estimations.set(exercice.id, reperes.estimation);
      return carteExerciceSeance(ids, exercice, { vitesses, records, reperes });
    }).join('')
    : carteVide('Aucun exercice', 'Ajoutez des exercices à ce jour dans la page Programme.');

  return {
    titre: jour.nom,
    ecranAllume: enCours(jour),   // l'iPhone ne se verrouille pas pendant la séance (voir repos.js)
    html: `
      <div class="seance">
      <section class="carte seance-resume">
        <p class="texte-secondaire">${echapper(bloc.nom)}<br>${quand.join(BLANC)}</p>
        <p class="progression" id="progression-seance" style="--part:${partFaite(faites, total)}">${faites}/${total} séries faites</p>
        <p class="texte-secondaire" id="tonnage-seance">${texteTonnage(jour)}</p>
        <div class="rangee">
          <a class="bouton bouton-secondaire bouton-petit" href="#/jour/${echapper(bloc.id)}/${echapper(semaine.id)}/${echapper(jour.id)}">Modifier la prescription</a>
          ${bloc.source ? `<button class="bouton bouton-secondaire bouton-petit" type="button" data-action="envoyer-seance-sheets" data-bloc="${echapper(bloc.id)}" data-jour="${echapper(jour.id)}">${jour.envoiSheets ? 'Renvoyer au Sheets' : 'Envoyer au Sheets'}</button>` : ''}
        </div>
        ${bloc.source ? `
          <p class="texte-secondaire">${jour.envoiSheets ? `Envoyée au Sheets du coach le ${formaterDateHeure(jour.envoiSheets)}` : (jour.repriseSheets ? `Reprise du Sheets du coach le ${formaterDateHeure(jour.repriseSheets)} (déjà notée là-bas)` : 'Pas encore envoyée au Sheets du coach')}</p>
        ` : ''}
      </section>
      <div class="seance-exercices">
        ${exercices}
        <section class="carte">
          <label class="etiquette-forte" for="notes-seance">Notes de séance</label>
          <textarea id="notes-seance" class="champ" rows="3" placeholder="Sommeil, douleurs, sensations…" data-changement="noter-seance" data-bloc="${echapper(bloc.id)}" data-semaine="${echapper(semaine.id)}" data-jour="${echapper(jour.id)}">${echapper(jour.notes ?? '')}</textarea>
          <p class="texte-secondaire">Gardées dans l’app et dans vos sauvegardes. Elles ne sont pas envoyées au coach.</p>
        </section>
      </div>
      <section class="carte seance-e1rm" id="e1rm-seance">${contenuE1rm(semaine, jour)}</section>
      </div>
    `,
    actions: `
      <a class="bouton bouton-secondaire bouton-retour" href="#/seance">Séances</a>
      <button class="bouton" type="button" data-action="terminer-seance" data-bloc="${echapper(bloc.id)}" data-semaine="${echapper(semaine.id)}" data-jour="${echapper(jour.id)}">Terminer</button>
    `,
  };
}

/** Point d'entrée de l'onglet : liste ou saisie selon l'adresse. */
async function afficherSeance(parametres) {
  return parametres.length >= 3 ? ecranSaisie(parametres) : ecranListe();
}

/* ==========================================================================
   5. Mise à jour de l'écran sans tout redessiner
   (pour ne pas fermer le clavier pendant la saisie)
   ========================================================================== */

function actualiserLigne(idExercice, index, serie, prescription, source = null, liste = 'series') {
  const ligne = document.getElementById(idLigne(idExercice, index, liste));
  if (!ligne) return;

  // Valeurs affichées (sauf dans un autre champ en cours de saisie)
  for (const champ of ['charge', 'repetitions', 'rpe', 'vitesse']) {
    const saisie = ligne.querySelector(`input[data-champ="${champ}"]`);
    if (saisie && (saisie === source || saisie !== document.activeElement)) {
      saisie.value = formaterNombre(serie[champ]);
    }
  }

  // Alertes (charge et RPE pour les séries de travail ; nombre de reps de la vidéo partout)
  const zone = ligne.querySelector('.serie-alerte');
  if (zone) {
    const alertes = alertesSerie(serie, prescription, liste);
    ligne.querySelector('input[data-champ="charge"]')?.classList.toggle('en-alerte', alertes.some((m) => m.startsWith('Charge')));
    ligne.querySelector('input[data-champ="rpe"]')?.classList.toggle('en-alerte', alertes.some((m) => m.startsWith('RPE')));
    zone.hidden = alertes.length === 0;
    zone.textContent = alertes.join('\n');
  }

  // Série faite ou non (la case compacte d'un palier garde son « ✓ »)
  ligne.classList.toggle('faite', serie.faite);
  const bascule = ligne.querySelector('.bascule-faite');
  bascule.setAttribute('aria-pressed', String(serie.faite));
  if (!bascule.classList.contains('bascule-compacte')) bascule.textContent = serie.faite ? '✓ Faite' : 'À faire';
}

/** Séance pas encore faite, ou d'aujourd'hui (pas une ancienne séance que l'on relit). */
function enCours(jour) {
  return !jour.dateRealisee || jour.dateRealisee === aujourdhui();
}

function texteTonnage(jour) {
  const kg = tonnage(jour.exercices);
  return kg > 0 ? `Tonnage : ${formaterTonnage(kg)}` : '';
}

/** Affiche ou retire « Record » sous chaque série. Renvoie les records de la séance. */
function actualiserRecords(jour) {
  const battus = recordsPrecedents ? recordsDeLaSeance(jour, recordsPrecedents) : new Map();
  for (const exercice of jour.exercices) {
    exercice.series.forEach((_, index) => {
      const ligne = document.getElementById(idLigne(exercice.id, index))?.querySelector('.serie-record');
      if (!ligne) return;
      const texte = battus.get(`${exercice.id}:${index}`) ?? '';
      ligne.hidden = texte === '';
      ligne.querySelector('span').textContent = texte;
    });
  }
  return battus;
}

/** Tout ce qui dépend des séries, après une saisie. Renvoie les records de la séance. */
function actualiserSeance(semaine, jour) {
  actualiserProgression(jour);
  actualiserE1rm(semaine, jour);
  actualiserDisques(jour);
  document.getElementById('tonnage-seance')?.replaceChildren(texteTonnage(jour));
  for (const exercice of jour.exercices) {
    const boutons = document.getElementById(`charges-${exercice.id}`);
    if (boutons) boutons.hidden = !attendUneCharge(exercice);
  }
  return actualiserRecords(jour);
}

/** Contenu de la carte « e1RM de la séance ». */
function contenuE1rm(semaine, jour) {
  const resultat = calculerE1rm(seriesDuJour(semaine, jour), { nonFaitesEnAttente: true });
  return `
    <h2>e1RM de la séance</h2>
    ${htmlResultats(resultat, { avecJour: false })}
    <p class="texte-secondaire">Moyenne des séries valides de Squat, Bench et Deadlift en format compétition. Variantes, accessoires et échauffements ne comptent pas.</p>
  `;
}

function actualiserE1rm(semaine, jour) {
  const carte = document.getElementById('e1rm-seance');
  if (carte) carte.innerHTML = contenuE1rm(semaine, jour);
}

function actualiserProgression(jour) {
  const zone = document.getElementById('progression-seance');
  if (!zone) return;
  const { faites, total } = avancement(jour);
  zone.textContent = `${faites}/${total} séries faites`;
  zone.style.setProperty('--part', partFaite(faites, total));   // la jauge dessous (v22)
}

/* ==========================================================================
   6. Enregistrement des saisies
   ========================================================================== */

/** Enregistre une valeur d'une série, puis met l'écran à jour. */
async function enregistrerValeur(element, champ, valeur) {
  const { bloc: idBloc, semaine: idSemaine, jour: idJour, exercice: idExercice } = element.dataset;
  const liste = element.dataset.liste ?? 'series';
  const index = Number(element.dataset.serie);

  const resultat = await modifierBloc(idBloc, (bloc) => {
    const { semaine, jour, exercice } = trouver(bloc, idSemaine, idJour, idExercice);
    const serie = lignesDe(exercice, liste)[index];
    if (!serie) throw new Error('Cette ligne n’existe plus.');
    const ancienne = serie[champ];
    serie[champ] = valeur;

    // Séries de travail : une charge saisie est proposée dans les séries suivantes
    // pas encore faites, si elles sont vides ou avaient la même charge (corriger la
    // série 1 corrige donc aussi les suivantes). Pas pour les paliers d'échauffement.
    const recopiees = [];
    if (liste === 'series' && champ === 'charge' && valeur !== null) {
      for (let i = index + 1; i < exercice.series.length; i += 1) {
        const suivante = exercice.series[i];
        if (!suivante.faite && (suivante.charge === null || suivante.charge === ancienne)) {
          suivante.charge = valeur;
          recopiees.push(i);
        }
      }
    }
    return { semaine, jour, exercice, recopiees };
  });

  const { semaine, jour, exercice, recopiees } = resultat;
  actualiserLigne(idExercice, index, lignesDe(exercice, liste)[index], exercice.prescription, element, liste);
  for (const i of recopiees) {
    actualiserLigne(idExercice, i, exercice.series[i], exercice.prescription);
  }
  if (liste === 'echauffement') {
    const resume = document.getElementById(`resume-echauffement-${idExercice}`);
    if (resume) resume.textContent = resumeEchauffement(exercice.echauffement);
  }
  actualiserSeance(semaine, jour);
}

/** Quand on quitte un champ modifié (charge, répétitions, RPE, vitesse). */
async function saisirSerie(saisie) {
  const champ = saisie.dataset.champ;
  const valeur = LECTURE[champ](saisie.value);
  await enregistrerValeur(saisie, champ, valeur);
}

/** Boutons − et + : la première pression donne la valeur prévue (ex. RPE cible). */
async function pasSerie(bouton) {
  const champ = bouton.dataset.champ;
  const regle = PAS[champ];
  const saisie = document.getElementById(bouton.dataset.saisie);
  const actuelle = LECTURE[champ](saisie.value);
  const depart = lireNombre(bouton.dataset.depart) ?? regle.min;
  const brute = actuelle === null ? depart : actuelle + Number(bouton.dataset.sens) * regle.pas;
  const valeur = Math.min(regle.max, Math.max(regle.min, brute));
  saisie.value = formaterNombre(valeur);
  await enregistrerValeur(saisie, champ, valeur);
}

/** La prochaine série à faire : la suivante de l'exercice, sinon la première qui reste. Vide si tout est fait. */
function texteSuite(jour, exercice) {
  const reste = (e) => e.series.findIndex((serie) => !serie.faite);
  const place = jour.exercices.indexOf(exercice);
  const ordre = [exercice, ...jour.exercices.slice(place + 1), ...jour.exercices.slice(0, place)];
  const suivant = ordre.find((e) => reste(e) !== -1);
  if (!suivant) return '';
  return `${suivant === exercice ? '' : `${suivant.nom}, `}série ${reste(suivant) + 1}`;
}

/** Case « Faite » : coche ou décoche la série. */
async function basculerFaite(bouton) {
  preparerSon();   // tout de suite : l'iPhone n'autorise le son du repos que pendant l'appui
  const { bloc: idBloc, semaine: idSemaine, jour: idJour, exercice: idExercice } = bouton.dataset;
  const liste = bouton.dataset.liste ?? 'series';
  const index = Number(bouton.dataset.serie);

  const { semaine, jour, exercice } = await modifierBloc(idBloc, (bloc) => {
    const trouve = trouver(bloc, idSemaine, idJour, idExercice);
    const serie = lignesDe(trouve.exercice, liste)[index];
    if (!serie) throw new Error('Cette ligne n’existe plus.');
    serie.faite = !serie.faite;
    // Première ligne cochée (échauffement compris) : la séance est datée d'aujourd'hui.
    if (serie.faite && !trouve.jour.dateRealisee) trouve.jour.dateRealisee = aujourdhui();
    return trouve;
  });

  const serie = lignesDe(exercice, liste)[index];
  actualiserLigne(idExercice, index, serie, exercice.prescription, null, liste);
  const record = actualiserSeance(semaine, jour).get(`${idExercice}:${index}`);
  if (serie.faite && serie.charge === null) afficherMessage('Série faite. Pensez à noter la charge.');
  else if (serie.faite && liste === 'series' && record) afficherMessage(record);

  // Repos : après une série de travail de la séance du jour, sauf la toute dernière
  if (liste !== 'series') return;
  const cle = `${idExercice}:${index}`;
  const suite = texteSuite(jour, exercice);
  if (!serie.faite) annulerReposDe(cle);
  else if (suite === '') arreterRepos();
  else if (enCours(jour)) {
    lancerReposApres({ exercice, serie: cle, suite: `Ensuite : ${suite}`, adresse: adresseSeance(idBloc, idSemaine, idJour) });
  }
}

/**
 * Boutons des repères (« 150 kg, dernière fois », « ≈ 152,5 kg pour 5 à RPE 8 ») : remplit
 * les séries à faire qui n'ont pas encore de charge, et seulement celles-là.
 */
async function mettreCharges(bouton) {
  const { bloc: idBloc, semaine: idSemaine, jour: idJour, exercice: idExercice } = bouton.dataset;
  const charges = bouton.dataset.charges.split(';').map(Number);
  const appliquer = async (modification) => {
    const { semaine, jour, exercice } = await modifierBloc(idBloc, (bloc) => {
      const trouve = trouver(bloc, idSemaine, idJour, idExercice);
      trouve.exercice.series.forEach(modification);
      return trouve;
    });
    exercice.series.forEach((serie, i) => actualiserLigne(idExercice, i, serie, exercice.prescription));
    actualiserSeance(semaine, jour);
  };

  const remplies = new Map();   // n° de série → charge mise, pour pouvoir annuler
  await appliquer((serie, i) => {
    if (serie.faite || aUneValeur(serie.charge)) return;
    serie.charge = charges[i] ?? charges.at(-1);
    remplies.set(i, serie.charge);
  });
  afficherMessage(`Charge mise dans ${pluriel(remplies.size, 'série')}`, {
    annuler: () => appliquer((serie, i) => {
      if (!serie.faite && remplies.has(i) && serie.charge === remplies.get(i)) serie.charge = null;
    }),
  });
}

/** La demi-barre ouvre la fenêtre « Disques » : les charges de l'exercice, sur celle de la prochaine série à faire. */
async function montrerDisques(bouton) {
  const { bloc: idBloc, semaine: idSemaine, jour: idJour, exercice: idExercice } = bouton.dataset;
  const { exercice } = trouver(await lireBloc(idBloc), idSemaine, idJour, idExercice);
  const lignes = lignesNommees(exercice).filter(({ serie }) => aUneValeur(serie.charge));
  // Une seule fois chaque charge, avec le nom de la première ligne qui l'utilise
  const charges = lignes
    .filter(({ serie }, i) => lignes.findIndex((autre) => autre.serie.charge === serie.charge) === i)
    .map(({ serie, libelle }) => ({ charge: serie.charge, libelle }));
  await ouvrirDisques({
    titre: exercice.nom,
    charges,
    choisie: prochaineCharge(exercice, estimations.get(idExercice) ?? null)?.charge ?? null,
    apres: async (reglages) => {   // autre barre ou autres disques : les dessins de la séance suivent
      reglagesBarre = reglages;
      const bloc = await lireBloc(idBloc);
      if (bloc) actualiserDisques(trouver(bloc, idSemaine, idJour).jour);
    },
  });
}

/** Notes de séance : enregistrées pendant la frappe, sans redessiner l'écran. */
async function noterSeance(zone) {
  clearTimeout(minuteurNotes);
  const { bloc: idBloc, semaine: idSemaine, jour: idJour } = zone.dataset;
  await modifierBloc(idBloc, (bloc) => {
    trouver(bloc, idSemaine, idJour).jour.notes = zone.value.trim();
  });
}

let minuteurNotes;
document.addEventListener('input', ({ target }) => {
  if (target.dataset?.changement !== 'noter-seance') return;
  clearTimeout(minuteurNotes);
  minuteurNotes = setTimeout(() => noterSeance(target).catch((erreur) => console.error('Notes :', erreur)), 600);
});

async function ajouterSerie(bouton) {
  const { bloc: idBloc, semaine: idSemaine, jour: idJour, exercice: idExercice } = bouton.dataset;
  const liste = bouton.dataset.liste ?? 'series';
  const index = await modifierBloc(idBloc, (bloc) => {
    const { exercice } = trouver(bloc, idSemaine, idJour, idExercice);
    const lignes = lignesDe(exercice, liste);
    // Nouvelle série : répétitions prévues ; nouveau palier : 1 répétition. Reprend la dernière charge.
    const nouvelle = nouvelleSerie(liste === 'series' ? exercice.prescription.repetitions : 1);
    nouvelle.charge = lignes.at(-1)?.charge ?? null;
    lignes.push(nouvelle);
    return lignes.length - 1;
  });
  signalerChangement(idLigne(idExercice, index, liste));
}

/** Ligne sans rien de noté (les répétitions sont déjà remplies d'après la prescription). */
function estVide(serie) {
  return !serie.faite && !serie.vbt && [serie.charge, serie.rpe, serie.vitesse].every((valeur) => !aUneValeur(valeur));
}

async function retirerSerie(bouton) {
  const { bloc: idBloc, semaine: idSemaine, jour: idJour, exercice: idExercice } = bouton.dataset;
  const liste = bouton.dataset.liste ?? 'series';
  const bloc = await lireBloc(idBloc);
  const { exercice } = trouver(bloc, idSemaine, idJour, idExercice);
  const lignes = lignesDe(exercice, liste);
  const derniere = lignes.at(-1);
  if (!derniere) return;
  const index = lignes.length - 1;
  const travail = liste === 'series';
  const nom = travail ? `Série ${index + 1}` : `Palier ${index + 1}`;
  // Une série prévue par la prescription revient toujours, vide, à l'affichage de la séance
  // (voir ecranSaisie) : la retirer, c'est seulement effacer ses valeurs.
  const prevue = travail && index < (exercice.prescription.nbSeries ?? 0);
  if (prevue && estVide(derniere)) {
    afficherMessage(`${nom} prévue au programme : laissez-la « À faire »`);
    return;
  }
  // Série filmée : sa trajectoire est effacée avec elle, on ne pourrait pas la rendre. On demande donc avant.
  if (derniere.vbt && !window.confirm(`${nom} de « ${exercice.nom} » : effacer ses valeurs et sa mesure vidéo ?`)) return;

  await modifierBloc(idBloc, (b) => {
    lignesDe(trouver(b, idSemaine, idJour, idExercice).exercice, liste).pop();
  });
  if (travail) annulerReposDe(`${idExercice}:${index}`);
  signalerChangement(`exercice-${idExercice}`);
  if (derniere.vbt) return;
  // v22 : retirée tout de suite, avec un bouton « Annuler » plutôt qu'une question à chaque fois
  afficherMessage(`${nom} ${prevue ? 'remise à zéro' : travail ? 'retirée' : 'retiré'}`, {
    annuler: async () => {
      await modifierBloc(idBloc, (b) => {
        const actuelles = lignesDe(trouver(b, idSemaine, idJour, idExercice).exercice, liste);
        // À sa place, en remplaçant la ligne vide qui l'a peut-être remplacée entre-temps
        actuelles.splice(index, actuelles[index] && estVide(actuelles[index]) ? 1 : 0, derniere);
      });
      signalerChangement(`exercice-${idExercice}`);
    },
  });
}

/**
 * « Proposer un ramp-up » : paliers calculés à partir de la charge de la première
 * série de travail (déjà saisie), sinon de la charge max prescrite, sinon demandée.
 */
async function proposerRampUpSeance(bouton) {
  const { bloc: idBloc, semaine: idSemaine, jour: idJour, exercice: idExercice } = bouton.dataset;
  const { exercice } = trouver(await lireBloc(idBloc), idSemaine, idJour, idExercice);

  let cible = exercice.series.find((serie) => aUneValeur(serie.charge))?.charge ?? exercice.prescription.chargeMax;
  if (!aUneValeur(cible)) {
    const reponse = window.prompt(`Charge de votre première série de travail en « ${exercice.nom} » (kg) ?`);
    if (reponse === null) return;
    cible = LECTURE.charge(reponse);
    if (!cible) throw new Error('Charge non comprise : tapez un nombre, par exemple 112,5.');
  }

  const paliers = proposerRampUp(cible, exercice.mouvement);
  if (paliers.length === 0) {
    throw new Error('Charge trop légère pour proposer un ramp-up : ajoutez vos paliers à la main avec « + Palier ».');
  }
  await modifierBloc(idBloc, (bloc) => {
    const trouve = trouver(bloc, idSemaine, idJour, idExercice);
    if ((trouve.exercice.echauffement ?? []).length > 0) return;   // déjà proposé entre-temps
    trouve.exercice.echauffement = paliers.map((palier) => ({ ...nouvelleSerie(palier.repetitions), charge: palier.charge }));
  });
  afficherMessage(`Ramp-up proposé pour ${formaterNombre(cible)} kg : modifiable`);
  signalerChangement(`echauffement-${idExercice}`);
}

async function terminerSeance(bouton) {
  const { bloc: idBloc, semaine: idSemaine, jour: idJour } = bouton.dataset;
  const bloc = await lireBloc(idBloc);
  const { faites, total } = avancement(trouver(bloc, idSemaine, idJour).jour);
  if (faites < total && !window.confirm(`${total - faites} série(s) ne sont pas cochées « Faite ». Terminer quand même ?`)) return;

  await modifierBloc(idBloc, (b) => {
    const { jour } = trouver(b, idSemaine, idJour);
    if (!jour.dateRealisee) jour.dateRealisee = aujourdhui();
  });
  arreterRepos();
  const { jour } = trouver(bloc, idSemaine, idJour);
  const records = recordsPrecedents ? recordsDeLaSeance(jour, recordsPrecedents).size : 0;
  const kg = tonnage(jour.exercices);
  afficherMessage(`Séance terminée : ${[`${faites}/${total} séries`, kg > 0 ? formaterTonnage(kg) : '', records > 0 ? pluriel(records, 'record') : '']
    .filter(Boolean).map((morceau) => morceau.replaceAll(' ', '\u00a0')).join(', ')}`);
  await proposerEnvoiApresSeance(idBloc, idJour);   // si le lien avec le Google Sheets est réglé
  allerA('#/seance');   // v19 : retour à la liste (en arrière si l'on en vient)
}

async function choisirBloc(liste) {
  await ecrireReglage('blocSeance', liste.value);
  signalerChangement();
}

/* ==========================================================================
   7. Ce que app.js utilise
   ========================================================================== */

export const ecransSeance = {
  seance: { onglet: 'seance', afficher: afficherSeance },
};

export const boutonsSeance = {
  'pas-serie': pasSerie,
  'basculer-faite': basculerFaite,
  'ajouter-serie': ajouterSerie,
  'retirer-serie': retirerSerie,
  'proposer-ramp-up': proposerRampUpSeance,
  'mettre-charges': mettreCharges,
  'ouvrir-disques': montrerDisques,
  'terminer-seance': terminerSeance,
};

export const changementsSeance = {
  'saisir-serie': saisirSerie,
  'noter-seance': noterSeance,
  'choisir-bloc-seance': choisirBloc,
};
