// FA 4 IT — js/historique.js
// v18 : la page « Historique » = la liste des séances faites, de la plus récente
// à la plus ancienne, groupées par mois ; chacune ouvre sa séance.
// v22 : recherche par exercice, séance, bloc ou note ; les charges de l'exercice cherché
// s'affichent sous chaque séance.
// v23 : les séances libres (renforcement, course…) sont dans la même liste, avec un filtre.
// v25 : une séance en cours n'y est pas encore ; elle arrive quand elle est faite (modele.js).
// Ce fichier fournit aussi à la page Suivi (suivi.js) :
//   - sectionsDuBloc : e1RM par mouvement sur tout le bloc et pour chaque semaine,
//     séries exclues, last warm-ups (repère de forme du jour), vitesses enregistrées ;
//   - htmlTableRpe : la table RPE utilisée, avec son contrôle.

import { lireBlocs, lireReglage, ecrireReglage, lireSeancesLibres } from './db.js';
import { TABLE_RPE } from './rpe-table.js';
import { calculerE1rm, seriesDuBloc, seriesDeLaSemaine, htmlResultats, verifierTable } from './e1rm.js';
import { BLANC, echapper, carteVide, dateLocale, formaterNombre, pluriel, sansCoupure, simplifier } from './ui.js';
import { exercicesVisibles, ligneSeanceLibre, texteDeRecherche } from './libre.js';
import { sectionVolume } from './records.js';
import { resumeSeries } from './reperes.js';
import { etatSeance } from './modele.js';

function signalerChangement() {
  window.dispatchEvent(new CustomEvent('donnees-modifiees', { detail: { cible: null } }));
}

/** 0.5 → « 0,50 » */
function formaterVitesse(valeur) {
  return valeur.toFixed(2).replace('.', ',');
}

/* ==========================================================================
   1. Vitesses enregistrées d'une semaine
   Les séries consécutives à la même charge et au même nombre de répétitions
   sont regroupées : « 110 kg × 5 : 0,50  0,49  0,48 m/s ».
   ========================================================================== */

function htmlVitesses(semaine) {
  const elements = [];
  let total = 0;

  for (const jour of semaine.jours) {
    for (const exercice of jour.exercices) {
      const mesurees = exercice.series.filter((serie) => serie.faite && serie.vitesse !== null && serie.vitesse !== undefined);
      if (mesurees.length === 0) continue;
      total += mesurees.length;

      const paquets = [];
      for (const serie of mesurees) {
        const dernier = paquets.at(-1);
        if (dernier && dernier.charge === serie.charge && dernier.repetitions === serie.repetitions) {
          dernier.vitesses.push(serie.vitesse);
        } else {
          paquets.push({ charge: serie.charge, repetitions: serie.repetitions, vitesses: [serie.vitesse] });
        }
      }

      const lignes = paquets
        .map((p) => `<span class="texte-secondaire">${formaterNombre(p.charge) || '?'} kg × ${formaterNombre(p.repetitions) || '?'} : ${p.vitesses.map(formaterVitesse).join(BLANC)} m/s</span>`)
        .join('');
      elements.push(`<li><strong>${echapper(jour.nom)}, ${echapper(exercice.nom)}</strong>${lignes}</li>`);
    }
  }

  if (total === 0) return '<p class="texte-secondaire">Aucune vitesse enregistrée.</p>';
  return `
    <details class="details">
      <summary>${pluriel(total, 'vitesse enregistrée', 'vitesses enregistrées')}</summary>
      <ul class="liste-vitesses">${elements.join('')}</ul>
    </details>
  `;
}

/* ==========================================================================
   1 bis. Last warm-ups d'une semaine
   Le dernier palier d'échauffement de chaque exercice, avec RPE et vitesse
   moyenne : à charge égale d'une semaine à l'autre, une vitesse plus basse
   ou un RPE plus haut signale un jour moins en forme.
   ========================================================================== */

function htmlLastWarmups(semaine) {
  const elements = [];
  for (const jour of semaine.jours) {
    for (const exercice of jour.exercices) {
      const dernier = (exercice.echauffement ?? []).at(-1);
      if (!dernier || (dernier.charge === null && !dernier.faite)) continue;
      const morceaux = [`${formaterNombre(dernier.charge) || '?'} kg × ${formaterNombre(dernier.repetitions) || '?'}`];
      if (dernier.rpe !== null && dernier.rpe !== undefined) morceaux.push(`RPE ${formaterNombre(dernier.rpe)}`);
      if (dernier.vitesse !== null && dernier.vitesse !== undefined) morceaux.push(`${formaterVitesse(dernier.vitesse)} m/s`);
      elements.push(`<li><strong>${echapper(jour.nom)}, ${echapper(exercice.nom)}</strong><span class="texte-secondaire">${morceaux.join(BLANC)}</span></li>`);
    }
  }
  if (elements.length === 0) return '';
  return `
    <details class="details">
      <summary>${pluriel(elements.length, 'last warm-up')}</summary>
      <ul class="liste-vitesses">${elements.join('')}</ul>
    </details>
  `;
}

/* ==========================================================================
   2. Table RPE utilisée, avec son contrôle
   ========================================================================== */

export function htmlTableRpe() {
  const rpes = Object.keys(TABLE_RPE).sort((a, b) => Number(b) - Number(a));
  const colonnes = Math.max(...rpes.map((rpe) => (Array.isArray(TABLE_RPE[rpe]) ? TABLE_RPE[rpe].length : 0)));
  const entete = Array.from({ length: colonnes }, (_, i) => `<th scope="col">${i + 1}</th>`).join('');
  const lignes = rpes.map((rpe) => {
    const valeurs = Array.isArray(TABLE_RPE[rpe]) ? TABLE_RPE[rpe] : [];
    const cases = Array.from({ length: colonnes }, (_, i) => `<td>${valeurs[i] === undefined ? '–' : echapper(formaterNombre(valeurs[i]))}</td>`).join('');
    return `<tr><th scope="row">${formaterNombre(Number(rpe))}</th>${cases}</tr>`;
  }).join('');

  const problemes = verifierTable();
  const controle = problemes.length > 0
    ? `<div class="alerte"><strong>Problème dans js/rpe-table.js</strong><ul class="liste-exclues">${problemes.map((p) => `<li>${echapper(p)}</li>`).join('')}</ul></div>`
    : '<p class="texte-secondaire">Table contrôlée : toutes les valeurs sont des pourcentages valides, qui diminuent avec les répétitions.</p>';

  return `
    <section class="carte">
      <details class="details">
        <summary>Table RPE (RTS) : % du 1RM</summary>
        <p class="texte-secondaire">Lignes : RPE ressenti. Colonnes : répétitions réalisées. Modifiable dans js/rpe-table.js.</p>
        <div class="tableau-defilant">
          <table class="table-rpe">
            <thead><tr><th scope="col">RPE</th>${entete}</tr></thead>
            <tbody>${lignes}</tbody>
          </table>
        </div>
      </details>
      ${controle}
    </section>
  `;
}

/* ==========================================================================
   3. Pour la page Suivi : l'e1RM dans le bloc, semaine par semaine
   ========================================================================== */

export async function sectionsDuBloc(blocs) {
  // Même bloc que dans la page Séance (choix partagé)
  const idChoisi = await lireReglage('blocSeance');
  const bloc = blocs.find((b) => b.id === idChoisi) ?? blocs[0];
  const choixBloc = blocs.length > 1
    ? `
      <section class="carte">
        <div class="groupe">
          <label class="etiquette" for="bloc-historique">Bloc</label>
          <div class="choix">
            <select id="bloc-historique" class="champ" data-changement="choisir-bloc-historique">
              ${blocs.map((b) => `<option value="${echapper(b.id)}"${b.id === bloc.id ? ' selected' : ''}>${echapper(b.nom)}</option>`).join('')}
            </select>
          </div>
        </div>
      </section>
    `
    : '';

  // Bloc entier
  const resultatBloc = calculerE1rm(seriesDuBloc(bloc));

  // Semaine par semaine (avec l'écart par rapport à la dernière semaine qui a des résultats)
  let precedent = null;
  const cartesSemaines = bloc.semaines.map((semaine) => {
    const resultat = calculerE1rm(seriesDeLaSemaine(semaine));
    const carte = `
      <section class="carte">
        <h2>Semaine ${formaterNombre(semaine.numero)}</h2>
        ${htmlResultats(resultat, { precedent, avecJour: true })}
        ${htmlLastWarmups(semaine)}
        ${htmlVitesses(semaine)}
      </section>
    `;
    if (resultat.groupes.length > 0) precedent = resultat;
    return carte;
  }).join('');

  return `
    <h2 class="titre-section">Dans le bloc</h2>
    ${choixBloc}
    <section class="carte">
      <h2>${echapper(bloc.nom)}</h2>
      <p class="texte-secondaire">e1RM moyen sur tout le bloc : Squat, Bench et Deadlift en format compétition (variantes, accessoires et échauffements non comptés).</p>
      ${htmlResultats(resultatBloc, { exclusions: 'resume' })}
    </section>
    ${sectionVolume(bloc)}
    <details class="details-section">
      <summary>Semaine par semaine</summary>
      <div class="details-section-contenu">
        ${cartesSemaines || carteVide('Aucune semaine', 'Ce bloc ne contient pas encore de semaine.')}
      </div>
    </details>
  `;
}

/* ==========================================================================
   4. La page Historique : les séances faites
   ========================================================================== */

function moisEnTitre(date) {
  const texte = date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/**
 * Toutes les séances, de la plus récente à la plus ancienne : { date, bloc, semaine, jour, faites,
 * filmees } pour la force, { date, libre } pour une séance libre.
 */
export function seancesFaites(blocs, libres) {
  const seances = libres.map((libre) => ({ date: libre.date, libre }));
  for (const bloc of blocs) {
    for (const semaine of bloc.semaines) {
      for (const jour of semaine.jours) {
        if (etatSeance(jour) !== 'faite') continue;
        let faites = 0;
        let filmees = 0;
        for (const exercice of jour.exercices) {
          for (const serie of exercice.series) {
            if (serie.faite) faites += 1;
            if (serie.vbt) filmees += 1;
          }
        }
        seances.push({ date: jour.dateRealisee, bloc, semaine, jour, faites, filmees });
      }
    }
  }
  return seances.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Cherche dans une séance (v22). Tous les mots doivent s'y trouver : nom de la séance, du bloc,
 * des exercices ou dans les notes. Renvoie null si elle ne correspond pas, sinon les exercices
 * dont le nom contient tous les mots (« pause » → chaque squat pause, avec ses charges).
 */
function chercher({ bloc, jour, libre }, mots) {
  const texte = simplifier(libre
    ? texteDeRecherche(libre)
    : [jour.nom, bloc.nom, jour.notes, ...jour.exercices.map((e) => e.nom)].join(' '));
  if (!mots.every((mot) => texte.includes(mot))) return null;
  return (libre ? exercicesVisibles(libre) : jour.exercices).filter((exercice) => {
    const nom = simplifier(exercice.nom);
    return mots.length > 0 && mots.every((mot) => nom.includes(mot));
  });
}

/** « Squat pause : 3 × 5 à 130 kg » (séries faites avec une charge). */
function resumeExercice(exercice) {
  const series = exercice.series.filter((serie) => serie.faite && serie.charge !== null && serie.charge !== undefined);
  return series.length > 0 ? `${exercice.nom} : ${resumeSeries(series)}` : exercice.nom;
}

function ligneSeance({ bloc, semaine, jour, faites, filmees, trouves }, avecBloc) {
  const date = dateLocale(jour.dateRealisee);
  const details = [`Semaine ${formaterNombre(semaine.numero) || '?'}`, pluriel(faites, 'série faite', 'séries faites')];
  if (filmees > 0) details.push(pluriel(filmees, 'filmée', 'filmées'));
  return `
    <a class="ligne-seance" href="#/seance/${echapper(bloc.id)}/${echapper(semaine.id)}/${echapper(jour.id)}">
      <span class="date-seance" aria-hidden="true">
        <span class="date-seance-jour">${date.toLocaleDateString('fr-FR', { weekday: 'short' })}</span>
        <strong>${date.getDate()}</strong>
      </span>
      <span class="ligne-seance-texte">
        <strong>${echapper(jour.nom)}</strong>
        <span class="texte-secondaire">${details.map((morceau) => morceau.replaceAll(' ', '\u00a0')).join(BLANC)}</span>
        ${avecBloc ? `<span class="texte-secondaire">${echapper(bloc.nom)}</span>` : ''}
        ${trouves.map((exercice) => `<span class="ligne-seance-trouve">${echapper(sansCoupure(resumeExercice(exercice)))}</span>`).join('')}
        ${jour.notes ? `<span class="ligne-seance-notes">« ${echapper(jour.notes)} »</span>` : ''}
        <span class="visuellement-cache">${date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </span>
      <span class="chevron" aria-hidden="true">›</span>
    </a>
  `;
}

// Les séances de l'écran affiché ; la recherche et le filtre en cours (gardés si l'on ouvre une séance puis revient)
let seancesAffichees = [];
let recherche = '';
let filtre = 'toutes';
const FILTRES = { toutes: 'Toutes', force: 'Force', libres: 'Libres' };

/** Les séances du filtre choisi. */
function seancesDuFiltre() {
  if (filtre === 'toutes') return seancesAffichees;
  return seancesAffichees.filter(({ libre }) => Boolean(libre) === (filtre === 'libres'));
}

/** Les séances qui correspondent à la recherche, groupées par mois, et la phrase qui les compte. */
function resultats() {
  const mots = simplifier(recherche).split(/\s+/).filter(Boolean);
  const candidates = seancesDuFiltre();
  const avecBloc = new Set(candidates.filter((s) => s.bloc).map((s) => s.bloc.id)).size > 1;
  const visibles = candidates
    .map((seance) => ({ ...seance, trouves: chercher(seance, mots) }))
    .filter((seance) => seance.trouves !== null);
  if (visibles.length === 0) {
    return {
      compte: 'Aucune séance trouvée',
      liste: carteVide(`Rien pour « ${recherche.trim()} »`, 'Essayez le nom d’un exercice, d’une séance ou d’un bloc.'),
    };
  }

  const mois = [];
  for (const seance of visibles) {
    const titre = moisEnTitre(dateLocale(seance.date));
    if (mois.at(-1)?.titre !== titre) mois.push({ titre, seances: [] });
    mois.at(-1).seances.push(seance);
  }
  return {
    compte: mots.length > 0
      ? `${pluriel(visibles.length, 'séance trouvée', 'séances trouvées')} sur ${candidates.length}`
      : `${pluriel(visibles.length, 'séance faite', 'séances faites')}. Touchez une séance pour la revoir.`,
    liste: mois.map((m) => `
      <section class="carte carte-mois">
        <h2>${m.titre}</h2>
        <div class="liste-seances">${m.seances.map((s) => (s.libre ? ligneSeanceLibre(s.libre, s.trouves) : ligneSeance(s, avecBloc))).join('')}</div>
      </section>
    `).join(''),
  };
}

// Pendant la frappe : seule la liste est redessinée, le clavier reste ouvert
document.addEventListener('input', ({ target }) => {
  if (target.id !== 'recherche-historique') return;
  recherche = target.value;
  actualiserListe();
});

function actualiserListe() {
  const { compte, liste } = resultats();
  document.getElementById('compte-historique').textContent = compte;
  document.getElementById('liste-historique').innerHTML = liste;
}

function filtrer(bouton) {
  filtre = bouton.dataset.filtre;
  for (const puce of document.querySelectorAll('.filtre-historique .puce-periode')) {
    puce.classList.toggle('active', puce === bouton);
    puce.setAttribute('aria-pressed', String(puce === bouton));
  }
  actualiserListe();
}

async function ecranHistorique() {
  const blocs = await lireBlocs();
  const seances = seancesFaites(blocs, await lireSeancesLibres());
  if (seances.length === 0) {
    return {
      titre: 'Historique',
      html: carteVide('Aucune séance faite', 'Les séances apparaissent ici dès qu’elles sont faites.'),
    };
  }
  seancesAffichees = seances;
  // Le filtre n'a de sens qu'avec les deux sortes de séances
  const lesDeux = seances.some(({ libre }) => libre) && seances.some(({ jour }) => jour);
  if (!lesDeux) filtre = 'toutes';
  const { compte, liste } = resultats();
  const noms = [...new Set(seances.flatMap(({ jour, libre }) => (libre ? exercicesVisibles(libre) : jour.exercices).map((exercice) => exercice.nom)))].sort((a, b) => a.localeCompare(b, 'fr'));

  return {
    titre: 'Historique',
    html: `
      <div class="recherche">
        <label class="visuellement-cache" for="recherche-historique">Chercher une séance</label>
        <svg class="icone" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
        <input id="recherche-historique" class="champ" type="search" placeholder="Exercice, séance, bloc, note…" value="${echapper(recherche)}" list="exercices-historique" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
        <datalist id="exercices-historique">${noms.map((nom) => `<option value="${echapper(nom)}"></option>`).join('')}</datalist>
      </div>
      ${lesDeux ? `
        <div class="periodes filtre-historique" role="group" aria-label="Séances à afficher">
          ${Object.entries(FILTRES).map(([cle, libelle]) => `<button class="puce-periode${cle === filtre ? ' active' : ''}" type="button" data-action="historique-filtrer" data-filtre="${cle}" aria-pressed="${cle === filtre}">${libelle}</button>`).join('')}
        </div>` : ''}
      <p id="compte-historique" class="texte-secondaire" role="status">${compte}</p>
      <div id="liste-historique" class="liste-mois">${liste}</div>
    `,
  };
}

async function choisirBloc(liste) {
  await ecrireReglage('blocSeance', liste.value);
  signalerChangement();
}

/* ==========================================================================
   5. Ce que app.js utilise
   ========================================================================== */

export const ecransHistorique = {
  historique: { onglet: 'historique', afficher: ecranHistorique },
};

export const boutonsHistorique = {
  'historique-filtrer': filtrer,
};

export const changementsHistorique = {
  'choisir-bloc-historique': choisirBloc,
};