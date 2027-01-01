// FA 4 IT — js/records.js
// Records et volume (v22), à partir des séries de travail faites :
//   - page Suivi : records par mouvement (charge la plus lourde, meilleur e1RM, meilleure
//     charge par nombre de répétitions), totaux, et volume de chaque semaine du bloc ;
//   - séance : une série qui bat un record est signalée tout de suite.
//
// Records : Squat, Bench et Deadlift EN FORMAT COMPÉTITION, comme pour l'e1RM.
// Record « sur 5 reps » = la charge la plus lourde faite pour au moins 5 répétitions.
// Volume : variantes comprises (un squat pause est du travail de squat).

import { compteDansE1rm, evaluerSerie, formaterE1rm } from './e1rm.js';
import { MOUVEMENTS, dateDeSeance } from './modele.js';
import { echapper, formaterDate, formaterNombre, pluriel, petiteUnite } from './ui.js';

const ORDRE = ['squat', 'bench', 'deadlift'];
const REPS_AFFICHEES = 10;

function aUneValeur(valeur) {
  return valeur !== null && valeur !== undefined;
}

/** Une série compte pour un record : faite, avec une charge et au moins une répétition. */
function serieValable(serie) {
  return serie.faite && serie.charge > 0 && serie.repetitions >= 1;
}

/* ==========================================================================
   1. Records
   ========================================================================== */

/** Séries valables d'un jour, dans l'ordre de la séance : [{ mouvement, cle, serie }]. */
function seriesRecord(jour) {
  return jour.exercices.filter(compteDansE1rm).flatMap((exercice) =>
    exercice.series
      .map((serie, index) => ({ mouvement: exercice.mouvement, cle: `${exercice.id}:${index}`, serie }))
      .filter(({ serie }) => serieValable(serie)));
}

/** Records vides : charge (la plus lourde), e1rm, et parReps[n] = meilleure charge pour au moins n reps. */
function recordsVides() {
  return Object.fromEntries(ORDRE.map((mouvement) => [mouvement, { charge: null, e1rm: null, parReps: [] }]));
}

/**
 * Compte une série dans les records (modifiés) et dit ce qu'elle bat : { charge, reps, e1rm }.
 * Une première fois n'est pas un record battu : il faut une marque à dépasser.
 */
function compterSerie(records, { mouvement, serie }, date, adresse) {
  const r = records[mouvement];
  const marque = { charge: serie.charge, repetitions: serie.repetitions, rpe: serie.rpe, date, adresse };
  const bat = { charge: false, reps: false, e1rm: false };

  if (r.charge === null || serie.charge > r.charge.charge) {
    bat.charge = r.charge !== null;
    r.charge = marque;
  }
  const avant = r.parReps[serie.repetitions];
  if (avant && serie.charge > avant.charge) bat.reps = true;
  for (let n = 1; n <= serie.repetitions; n += 1) {
    if (!r.parReps[n] || serie.charge > r.parReps[n].charge) r.parReps[n] = marque;
  }
  const { e1rm } = evaluerSerie(serie);
  if (aUneValeur(e1rm) && (r.e1rm === null || e1rm > r.e1rm.e1rm + 0.05)) {   // 0,05 : même valeur une fois arrondie
    bat.e1rm = r.e1rm !== null;
    r.e1rm = { ...marque, e1rm };
  }
  return bat;
}

/** Tous les jours réalisés, du plus ancien au plus récent. */
function joursFaits(blocs) {
  return blocs
    .flatMap((bloc) => bloc.semaines.flatMap((semaine) => semaine.jours
      .filter((jour) => jour.dateRealisee)
      .map((jour) => ({ jour, adresse: `#/seance/${bloc.id}/${semaine.id}/${jour.id}` }))))
    .sort((a, b) => a.jour.dateRealisee.localeCompare(b.jour.dateRealisee));
}

export function calculerRecords(blocs) {
  const records = recordsVides();
  for (const { jour, adresse } of joursFaits(blocs)) {
    for (const element of seriesRecord(jour)) compterSerie(records, element, jour.dateRealisee, adresse);
  }
  return records;
}

/** Records d'avant une séance : la base à laquelle ses séries sont comparées. */
export function recordsAvant(blocs, jour) {
  const jusquA = dateDeSeance(jour) ?? '9999';
  const autres = blocs.map((bloc) => ({
    ...bloc,
    semaines: bloc.semaines.map((semaine) => ({
      ...semaine,
      jours: semaine.jours.filter((j) => j.id !== jour.id && j.dateRealisee && j.dateRealisee <= jusquA),
    })),
  }));
  return calculerRecords(autres);
}

/** Records battus dans une séance : Map('idExercice:n°' → « Record : 5 reps à 152,5 kg, e1RM 179,2 kg »). */
export function recordsDeLaSeance(jour, avant) {
  const records = structuredClone(avant);
  const battus = new Map();
  for (const element of seriesRecord(jour)) {
    const bat = compterSerie(records, element, dateDeSeance(jour), '');
    const textes = [];
    if (bat.charge) textes.push(`${formaterNombre(element.serie.charge)}\u00a0kg, votre plus lourd`);
    else if (bat.reps) textes.push(`${pluriel(element.serie.repetitions, 'rep', 'reps')} à ${formaterNombre(element.serie.charge)}\u00a0kg`);
    if (bat.e1rm) textes.push(`e1RM ${formaterE1rm(records[element.mouvement].e1rm.e1rm)}`);
    if (textes.length > 0) battus.set(element.cle, `Record : ${textes.join(', ')}`);
  }
  return battus;
}

/* ==========================================================================
   2. Tonnage
   ========================================================================== */

/** Charge × répétitions des séries de travail faites (kg). */
export function tonnage(exercices) {
  return exercices.reduce((total, exercice) => total + exercice.series
    .filter(serieValable)
    .reduce((somme, serie) => somme + serie.charge * serie.repetitions, 0), 0);
}

/** 8450 → « 8,5 t » ; 640 → « 640 kg » */
export function formaterTonnage(kg) {
  if (kg < 1000) return `${formaterNombre(Math.round(kg))}\u00a0kg`;
  return `${(kg / 1000).toFixed(1).replace('.', ',')}\u00a0t`;
}

/* ==========================================================================
   3. Page Suivi
   ========================================================================== */

/** « 160 kg × 5 @ RPE 8 » */
function ecrireMarque({ charge, repetitions, rpe }) {
  return `${formaterNombre(charge)}\u00a0kg × ${formaterNombre(repetitions)}${aUneValeur(rpe) ? ` @\u00a0RPE\u00a0${formaterNombre(rpe)}` : ''}`;
}

function ligneRecord(titre, valeur, marque) {
  return `
    <a class="ligne-record" href="${echapper(marque.adresse)}">
      <span class="ligne-record-texte"><span class="e1rm-nom">${titre}</span><span class="texte-secondaire">${ecrireMarque(marque)}</span><span class="texte-secondaire">${formaterDate(marque.date)}</span></span>
      <strong class="e1rm-valeur">${petiteUnite(valeur)}</strong>
      <span class="chevron" aria-hidden="true">›</span>
    </a>`;
}

function carteRecords(mouvement, { charge, e1rm, parReps }) {
  if (!charge) return '';
  const lignes = parReps.slice(1, REPS_AFFICHEES + 1).map((marque, i) => `
    <tr><th scope="row">${i + 1}</th><td class="nombre fort">${formaterNombre(marque.charge)} kg</td><td class="nombre">${formaterDate(marque.date)}</td></tr>`).join('');
  return `
    <section class="carte carte-records">
      <h2>${MOUVEMENTS[mouvement]}</h2>
      <div>
        ${ligneRecord('Plus lourd', `${formaterNombre(charge.charge)}\u00a0kg`, charge)}
        ${e1rm ? ligneRecord('Meilleur e1RM', formaterE1rm(e1rm.e1rm), e1rm) : ''}
      </div>
      <details class="details">
        <summary>Par nombre de répétitions</summary>
        <table class="tableau-vitesse">
          <thead><tr><th scope="col">Reps</th><th scope="col" class="nombre">Charge</th><th scope="col" class="nombre">Date</th></tr></thead>
          <tbody>${lignes}</tbody>
        </table>
      </details>
    </section>`;
}

/** Section « Records » : une carte par mouvement, et les totaux quand les trois existent. */
export function sectionRecords(blocs) {
  const records = calculerRecords(blocs);
  const cartes = ORDRE.map((mouvement) => carteRecords(mouvement, records[mouvement])).join('');
  if (!cartes) return '';
  const somme = (cle) => ORDRE.reduce((total, m) => total + records[m][cle][cle], 0);
  const total = (cle) => (ORDRE.every((m) => records[m][cle]) ? somme(cle) : null);
  const [totalReel, totalE1rm] = [total('charge'), total('e1rm')];
  return `
    <h2 class="titre-section">Records</h2>
    ${totalReel !== null ? `
      <section class="carte carte-totaux">
        <h2>Total des trois mouvements</h2>
        <div class="chiffres-suivi">
          <div><span class="etiquette-chiffre">Plus lourds faits</span><strong>${petiteUnite(`${formaterNombre(totalReel)} kg`)}</strong></div>
          ${totalE1rm !== null ? `<div><span class="etiquette-chiffre">Meilleurs e1RM</span><strong>${petiteUnite(formaterE1rm(totalE1rm))}</strong></div>` : ''}
        </div>
      </section>` : ''}
    <div class="grille-suivi grille-compacte">${cartes}</div>
    <p class="texte-secondaire">Depuis le début, sur toutes vos séries en format compétition. Touchez un record pour revoir sa séance.</p>
  `;
}

/** Volume d'un bloc : pour chaque mouvement, une barre par semaine. */
export function sectionVolume(bloc) {
  const cartes = ORDRE.map((mouvement) => {
    const semaines = bloc.semaines.map((semaine) => {
      const exercices = semaine.jours.flatMap((jour) => jour.exercices).filter((exercice) => exercice.mouvement === mouvement);
      return {
        numero: semaine.numero,
        kg: tonnage(exercices),
        faites: exercices.reduce((n, e) => n + e.series.filter((serie) => serie.faite).length, 0),
        prevues: exercices.reduce((n, e) => n + Math.max(e.series.length, e.prescription.nbSeries ?? 0), 0),
      };
    });
    const maximum = Math.max(...semaines.map((s) => s.kg));
    if (!(maximum > 0)) return '';
    const barres = semaines.map(({ numero, kg, faites, prevues }) => `
      <li>
        <span class="volume-semaine">S${formaterNombre(numero) || '?'}</span>
        <span class="volume-piste" aria-hidden="true"><span class="volume-barre" style="--part:${(kg / maximum).toFixed(3)}"></span></span>
        <strong class="volume-tonnage">${kg > 0 ? formaterTonnage(kg) : '–'}</strong>
        <span class="volume-series">${faites}/${prevues}<span class="visuellement-cache"> séries faites</span></span>
      </li>`).join('');
    return `
      <section class="carte">
        <h2>${MOUVEMENTS[mouvement]}</h2>
        <div class="volume-entete" aria-hidden="true"><span></span><span></span><span>Tonnage</span><span>Séries</span></div>
        <ol class="volume">${barres}</ol>
      </section>`;
  }).join('');
  if (!cartes) return '';
  return `
    <h2 class="titre-section">Volume par semaine</h2>
    <div class="grille-suivi grille-compacte">${cartes}</div>
    <p class="texte-secondaire">Tonnage = charge × répétitions des séries de travail faites, variantes comprises. Séries : faites sur prévues.</p>
  `;
}
