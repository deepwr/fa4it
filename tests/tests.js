// FA 4 IT — tests/tests.js
// Un test par bug corrigé, sur des séances inventées. Rien n'est lu ni écrit dans la base de l'app.
// Pour les lancer : ouvrir tests/ avec Live Server.

import {
  aujourdhui, cloreSeance, etatSeance, nouveauBloc, nouveauJour, nouvelExercice, nouvelleSemaine, nouvelleSerie,
  seancesAFaire, suivreSeance,
} from '../js/modele.js';
import { prochaineCharge } from '../js/disques.js';
import { indexDesExercices, reperesExercice } from '../js/reperes.js';
import { seancesFaites } from '../js/historique.js';

function egal(obtenu, attendu, quoi) {
  const [a, b] = [JSON.stringify(obtenu), JSON.stringify(attendu)];
  if (a !== b) throw new Error(`${quoi} : ${a} au lieu de ${b}`);
}

/** Un bench de 2 séries de 5 à RPE 8, avec la charge max du coach (ou null). */
function bench(chargeMax) {
  const exercice = nouvelExercice('Bench', 'bench');
  exercice.prescription = { nbSeries: 2, repetitions: 5, rpeCible: 8, chargeMax };
  exercice.series = [nouvelleSerie(5), nouvelleSerie(5)];
  return exercice;
}

/** Un bloc d'une semaine : une séance par charge max donnée. */
function bloc(...charges) {
  const nouveau = nouveauBloc('Bloc de test');
  const semaine = nouvelleSemaine(1);
  semaine.jours = charges.map((charge, i) => ({ ...nouveauJour(`J${i + 1}`), exercices: [bench(charge)] }));
  nouveau.semaines = [semaine];
  return { nouveau, jours: semaine.jours };
}

/** Coche ou décoche une ligne, comme l'écran de séance. */
function cocher(jour, serie, faite = true) {
  serie.faite = faite;
  suivreSeance(jour);
}

const noms = (seances) => seances.map(({ jour }) => jour.nom);

const TESTS = {
  // Bug 1 (v24) : 65 kg à RPE 8 la semaine d'avant → l'app estimait 65 kg et l'affichait à la
  // place des 70 kg du coach.
  'Barre : la charge du coach (70 kg) passe avant la charge estimée (65 kg)': () => {
    const { nouveau, jours: [j1, j2] } = bloc(65, 70);
    for (const serie of j1.exercices[0].series) Object.assign(serie, { faite: true, charge: 65, rpe: 8 });
    j1.dateRealisee = aujourdhui();
    const exercice = j2.exercices[0];
    const { estimation } = reperesExercice(indexDesExercices([nouveau]), j2, exercice);
    egal(estimation, 65, 'charge estimée');
    egal(prochaineCharge(exercice, estimation, { paliers: false }), { charge: 70, libelle: 'charge max', exacte: true }, 'accueil');
    egal(prochaineCharge(exercice, estimation), { charge: 70, libelle: 'charge max', exacte: true }, 'séance');
    // Sans charge du coach, l'estimation sert toujours ; une charge tapée passe avant tout
    exercice.prescription.chargeMax = null;
    egal(prochaineCharge(exercice, estimation).charge, 65, 'sans charge du coach');
    exercice.prescription.chargeMax = 70;
    exercice.series[0].charge = 67.5;
    egal(prochaineCharge(exercice, estimation).charge, 67.5, 'charge tapée');
  },

  // Bug 2 (v24) : une seule case cochée, et la séance était « faite ».
  'Séance : en cours dès la première case, faite à la dernière série': () => {
    const { nouveau, jours: [j1, j2] } = bloc(65, 70);
    const [serie1, serie2] = j1.exercices[0].series;
    const historique = () => noms(seancesFaites([nouveau], []));
    egal(etatSeance(j1), 'a-faire', 'avant');

    cocher(j1, serie1);
    egal(etatSeance(j1), 'en-cours', 'une série sur deux');
    egal(j1.dateRealisee, null, 'date réalisée');
    egal(noms(seancesAFaire(nouveau)), ['J1', 'J2'], 'accueil');
    egal(historique(), [], 'Historique');

    cocher(j1, serie2);
    egal(etatSeance(j1), 'faite', 'deux séries sur deux');
    egal(noms(seancesAFaire(nouveau)), ['J2'], 'accueil ensuite');
    egal(historique(), ['J1'], 'Historique ensuite');

    cocher(j1, serie2, false);
    egal(etatSeance(j1), 'en-cours', 'dernière série décochée');
    cocher(j1, serie1, false);
    egal(etatSeance(j1), 'a-faire', 'tout décoché');

    // Un palier d'échauffement suffit à la commencer, même hors de l'ordre du programme
    j2.exercices[0].echauffement = [nouvelleSerie(8)];
    cocher(j2, j2.exercices[0].echauffement[0]);
    egal(noms(seancesAFaire(nouveau)), ['J2', 'J1'], 'séance en cours en tête');
  },

  'Séance : « Terminer » la clôt, à la date où elle a commencé': () => {
    const { nouveau, jours: [j1] } = bloc(65);
    cocher(j1, j1.exercices[0].series[0]);
    j1.dateCommencee = '2026-01-05';   // commencée un autre jour
    cloreSeance(j1);
    egal([etatSeance(j1), j1.dateRealisee], ['faite', '2026-01-05'], 'terminée');
    egal(noms(seancesFaites([nouveau], [])), ['J1'], 'Historique');
    cocher(j1, j1.exercices[0].series[0], false);
    egal([etatSeance(j1), j1.dateRealisee], ['faite', '2026-01-05'], 'corrigée ensuite');
  },

  'Séance enregistrée avant la v25 : son état et sa date ne changent pas': () => {
    const { jours: [j1] } = bloc(65);
    j1.exercices[0].series[0].faite = true;
    j1.dateRealisee = '2026-01-05';
    delete j1.dateCommencee;   // ce champ n'existait pas
    const avant = JSON.stringify(j1);
    suivreSeance(j1);
    egal(JSON.stringify(j1), avant, 'séance incomplète');
    cocher(j1, j1.exercices[0].series[1]);
    cocher(j1, j1.exercices[0].series[1], false);
    egal(JSON.stringify(j1), avant, 'case cochée puis décochée');
  },
};

export function lancerTests() {
  return Object.entries(TESTS).map(([nom, test]) => {
    try {
      test();
      return { nom, erreur: null };
    } catch (erreur) {
      return { nom, erreur: erreur.message };
    }
  });
}
