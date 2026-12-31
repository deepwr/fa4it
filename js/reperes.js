// FA 4 IT — js/reperes.js
// Les repères d'un exercice pendant la séance (v22) :
//   - LA DERNIÈRE FOIS : ce que vous avez fait à la séance précédente du même exercice ;
//   - UNE CHARGE ESTIMÉE pour la prescription du jour (ex. 5 reps à RPE 8), calculée
//     avec la table RPE à partir de l'e1RM moyen de cette dernière fois.
// « Même exercice » = même nom, comme pour la vitesse à charge égale (voir vitesse.js).
// Ce sont des repères : rien n'est rempli sans un appui de votre part.

import { evaluerSerie, pourcentage1RM } from './e1rm.js';
import { aujourdhui, dateDeSeance } from './modele.js';
import { echapper, formaterDateCourte, formaterNombre, sansCoupure } from './ui.js';
import { cleExercice } from './vitesse.js';

const PAS_DE_CHARGE = 2.5;          // kg : arrondi de la charge estimée
const JOURS_FIABLES = 180;          // au-delà, un e1RM est trop ancien pour estimer une charge
const GROUPES_AFFICHES = 3;         // « 1 × 5 à 150 kg, 3 × 5 à 140 kg… »

function aUneValeur(valeur) {
  return valeur !== null && valeur !== undefined;
}

/** Séries de travail faites avec une charge. */
function seriesUtiles(exercice) {
  return exercice.series.filter((serie) => serie.faite && aUneValeur(serie.charge));
}

/**
 * Tous les exercices faits, rangés par nom : Map(nom → [{ date, series, adresse }]),
 * du plus ancien au plus récent.
 */
export function indexDesExercices(blocs) {
  const index = new Map();
  for (const bloc of blocs) {
    for (const semaine of bloc.semaines) {
      for (const jour of semaine.jours) {
        if (!jour.dateRealisee) continue;
        for (const exercice of jour.exercices) {
          const series = seriesUtiles(exercice);
          if (series.length === 0) continue;
          const cle = cleExercice(exercice.nom);
          if (!index.has(cle)) index.set(cle, []);
          index.get(cle).push({ date: jour.dateRealisee, idJour: jour.id, series, adresse: `#/seance/${bloc.id}/${semaine.id}/${jour.id}` });
        }
      }
    }
  }
  for (const fois of index.values()) fois.sort((a, b) => a.date.localeCompare(b.date));
  return index;
}

/** « 3 × 5 à 150 kg » ou « 1 × 5 à 150 kg, 3 × 5 à 140 kg » (séries identiques qui se suivent). */
export function resumeSeries(series) {
  const groupes = [];
  for (const serie of series) {
    const dernier = groupes.at(-1);
    if (dernier && dernier.charge === serie.charge && dernier.repetitions === serie.repetitions) dernier.nombre += 1;
    else groupes.push({ nombre: 1, charge: serie.charge, repetitions: serie.repetitions });
  }
  const textes = groupes.slice(0, GROUPES_AFFICHES)
    .map((g) => `${g.nombre} × ${formaterNombre(g.repetitions) || '?'} à ${formaterNombre(g.charge)} kg`);
  if (groupes.length > GROUPES_AFFICHES) textes.push('…');
  return textes.join(', ');
}

/** « RPE 7 » ou « RPE 7 à 8,5 », ou vide. */
function resumeRpe(series) {
  const rpes = series.map((serie) => serie.rpe).filter(aUneValeur);
  if (rpes.length === 0) return '';
  const [bas, haut] = [Math.min(...rpes), Math.max(...rpes)];
  return `RPE ${formaterNombre(bas)}${haut > bas ? ` à ${formaterNombre(haut)}` : ''}`;
}

/** e1RM moyen des séries valides d'une fois, ou null. */
function e1rmMoyen(series) {
  const valeurs = series.map((serie) => evaluerSerie(serie).e1rm).filter(aUneValeur);
  return valeurs.length > 0 ? valeurs.reduce((a, b) => a + b, 0) / valeurs.length : null;
}

/**
 * Repères d'un exercice d'une séance : { derniere, estimation } (chacun peut être null).
 * derniere   : la fois précédente ({ date, series, adresse }) ;
 * estimation : charge pour la prescription du jour, jamais au-dessus de la charge max du coach.
 */
export function reperesExercice(index, jour, exercice) {
  const jusquA = dateDeSeance(jour) ?? aujourdhui();
  const avant = (index.get(cleExercice(exercice.nom)) ?? [])
    .filter((fois) => fois.idJour !== jour.id && fois.date <= jusquA);
  const derniere = avant.at(-1) ?? null;

  const { repetitions, rpeCible, chargeMax } = exercice.prescription;
  const pourcentage = pourcentage1RM(repetitions, rpeCible);
  let estimation = null;
  if (pourcentage !== null) {
    const limite = new Date(`${jusquA}T12:00:00Z`);
    limite.setUTCDate(limite.getUTCDate() - JOURS_FIABLES);
    const base = avant.findLast((fois) => e1rmMoyen(fois.series) !== null);
    if (base && base.date >= limite.toISOString().slice(0, 10)) {
      const charge = Math.round(e1rmMoyen(base.series) * pourcentage / 100 / PAS_DE_CHARGE) * PAS_DE_CHARGE;
      estimation = aUneValeur(chargeMax) ? Math.min(charge, chargeMax) : charge;
    }
  }
  return { derniere, estimation };
}

/** Vrai s'il reste une série à faire sans charge : c'est là que les boutons servent. */
export function attendUneCharge(exercice) {
  return exercice.series.some((serie) => !serie.faite && !aUneValeur(serie.charge));
}

/**
 * Encadré des repères, au-dessus des séries. attributs : les data-… de l'exercice.
 * Les boutons disparaissent dès que les charges sont notées.
 */
export function htmlReperes({ derniere, estimation }, exercice, attributs) {
  if (!derniere && estimation === null) return '';
  const boutons = [];
  const { repetitions, rpeCible, chargeMax } = exercice.prescription;
  const charges = new Set(derniere?.series.map((serie) => serie.charge));
  const permises = !aUneValeur(chargeMax) || Math.max(...charges) <= chargeMax;   // jamais proposer plus que le coach
  const identiques = charges.size === 1 && charges.has(estimation);               // un seul bouton suffit
  if (derniere && permises) {
    const texte = charges.size === 1 ? `${formaterNombre(derniere.series[0].charge)} kg` : 'Mêmes charges';
    boutons.push(`<button class="puce-charge" type="button" data-action="mettre-charges" data-charges="${derniere.series.map((serie) => serie.charge).join(';')}" ${attributs}><strong>${texte}</strong><small>dernière fois${identiques ? ` et RPE ${formaterNombre(rpeCible)}` : ''}</small></button>`);
  }
  if (estimation !== null && !identiques) {
    boutons.push(`<button class="puce-charge" type="button" data-action="mettre-charges" data-charges="${estimation}" ${attributs}><strong>≈ ${formaterNombre(estimation)} kg</strong><small>pour ${formaterNombre(repetitions)} reps à RPE ${formaterNombre(rpeCible)}</small></button>`);
  }
  const rpe = derniere ? resumeRpe(derniere.series) : '';
  return `
    <div class="reperes">
      ${derniere ? `<p class="reperes-texte"><a class="reperes-date" href="${echapper(derniere.adresse)}">Dernière fois, ${formaterDateCourte(derniere.date, { avecJour: false })}</a><span>${sansCoupure(resumeSeries(derniere.series))}${rpe ? `, ${rpe}` : ''}</span></p>` : ''}
      <div class="puces-charges" id="charges-${echapper(exercice.id)}"${attendUneCharge(exercice) ? '' : ' hidden'}>${boutons.join('')}</div>
    </div>
  `;
}
