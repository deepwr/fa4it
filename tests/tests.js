// FA 4 IT — tests/tests.js
// Un test par bug corrigé, sur des séances et des trajectoires de barre inventées. Rien n'est lu ni écrit dans la base de l'app.
// Pour les lancer : ouvrir tests/ avec Live Server.

import {
  aujourdhui, cloreSeance, etatSeance, nouveauBloc, nouveauJour, nouvelExercice, nouvelleSemaine, nouvelleSerie,
  seancesAFaire, suivreSeance,
} from '../js/modele.js';
import { prochaineCharge } from '../js/disques.js';
import { indexDesExercices, reperesExercice } from '../js/reperes.js';
import { seancesFaites } from '../js/historique.js';
import { resultats, suivre } from '../js/vbt-analyse.js';
import { etatALInstant, departsDesPassages, coteDuPanneau, dessinerIncrustation, tailleDeSortie, reglagesDeLEncodeur } from '../js/vbt-video.js';
import { ecrireMp4, lireMp4, lecteurDOctets, remettreAuPropre } from '../js/mp4.js';
import { filmer } from '../js/camera.js';
import { htmlSemaines, montrerSemaineValidee, semaineComplete } from '../js/lampes.js';
import { confirmer, htmlNom, petiteUnite } from '../js/ui.js';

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

/**
 * Mesure vidéo d'une barre inventée, comme si l'app l'avait suivie : points = [[seconde, hauteur en cm], …],
 * reliés en douceur ; saut = disque perdu, [seconde, cm] ajoutés d'un coup à partir de cet instant.
 */
function mesurer(points, { cadence = 60, saut = null, premiereImage = 0 } = {}) {
  const rayon = 50;   // pixels
  const cmParPixel = 22.5 / rayon;
  const suivi = { t: [], X: [], Y: [], S: [], C: [] };
  for (let i = 0; i / cadence <= points.at(-1)[0]; i += 1) {
    const t = i / cadence;
    const k = Math.max(1, points.findIndex(([seconde]) => seconde >= t));
    const [[t0, h0], [t1, h1]] = [points[k - 1], points[k]];
    let hauteur = h0 + ((h1 - h0) * (1 - Math.cos((Math.PI * (t - t0)) / (t1 - t0)))) / 2;
    if (saut && t >= saut[0]) hauteur += saut[1];
    if (i === 0) hauteur += premiereImage;
    suivi.t.push(t); suivi.X.push(200); suivi.Y.push(500 - hauteur / cmParPixel); suivi.S.push(100); suivi.C.push(0.95);
  }
  return resultats(suivi, { a: rayon, b: rayon }, 0.45);
}

/**
 * Une vidéo de deadlift entièrement dessinée, 2 reps de 50 cm : une toile qui se comporte comme une balise
 * <video> et redessine la scène à l'instant demandé. À chaque contact du sol, la face est floue pendant
 * 0,1 s : seul le disque de derrière, décalé de 6 cm, garde un bord net. Le disque a aussi roulé un peu.
 */
function videoDessinee() {
  const rayon = 60;   // pixels
  const cm = rayon / 22.5;
  const etapes = [[0, 0], [0.5, 0], [1.7, 50], [2, 50], [2.4, 0], [3, 0], [4.2, 50], [4.5, 50], [4.9, 0], [5.4, 0]];
  const sols = [2.4, 4.9];
  const hauteur = (t) => {
    const k = Math.max(1, etapes.findIndex(([seconde]) => seconde >= t));
    const [[t0, h0], [t1, h1]] = [etapes[k - 1], etapes[k]];
    return h0 + ((h1 - h0) * (1 - Math.cos((Math.PI * (t - t0)) / (t1 - t0)))) / 2;
  };
  const toile = document.createElement('canvas');
  toile.width = 480;
  toile.height = 480;
  const ctx = toile.getContext('2d');
  const disque = (x, y, couleur, bord) => {
    ctx.beginPath();
    ctx.ellipse(x, y, 0.8 * rayon, rayon, 0, 0, 2 * Math.PI);
    ctx.fillStyle = couleur;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = bord;
    ctx.stroke();
  };
  const dessiner = (t) => {
    const y = 360 - hauteur(t) * cm;
    const flou = sols.some((sol) => t >= sol - 0.05 && t <= sol + 0.05);
    ctx.fillStyle = '#404040';
    ctx.fillRect(0, 0, 480, 480);
    disque(200 + 6 * cm, y, '#6a6a6a', '#e0e0e0');
    disque(200, y, '#6a6a6a', flou ? '#6a6a6a' : '#a0a0a0');
    if (flou) return;
    // La face : des marques claires et sombres, inégales, qui tournent avec le disque
    ctx.save();
    ctx.translate(200, y);
    ctx.scale(0.8, 1);
    ctx.rotate(sols.filter((sol) => t > sol).length * 0.35);
    [[0, '#fff'], [0.9, '#111'], [2.2, '#fff'], [3.1, '#ddd'], [4.6, '#111']].forEach(([angle, couleur]) => {
      ctx.beginPath();
      ctx.arc(0, 0, 0.62 * rayon, angle, angle + 0.5);
      ctx.lineWidth = 0.28 * rayon;
      ctx.strokeStyle = couleur;
      ctx.stroke();
    });
    ctx.restore();
  };
  let temps = 0;
  Object.defineProperties(toile, {
    videoWidth: { value: 480 },
    videoHeight: { value: 480 },
    duration: { value: etapes.at(-1)[0] },
    currentTime: {
      get: () => temps,
      set: (t) => { temps = t; dessiner(t); queueMicrotask(() => toile.dispatchEvent(new Event('seeked'))); },
    },
  });
  dessiner(0);
  return { video: toile, cadre: { x: 200, y: 360, a: rayon, b: 0.8 * rayon }, cm };
}

/** Vérifie un nombre à une tolérance près. */
function proche(obtenu, attendu, tolerance, quoi) {
  if (!(Math.abs(obtenu - attendu) <= tolerance)) throw new Error(`${quoi} : ${obtenu?.toFixed?.(3)} au lieu de ${attendu} (± ${tolerance})`);
}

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

  // Bug 3 (v25) : barre lâchée après un deadlift → le suivi saute sur le mur, et l'app comptait
  // près d'un mètre de course dans la rep, sans la signaler.
  'Vidéo : disque perdu quand la barre est lâchée, la rep d’avant reste juste': () => {
    const deadlift = [[0, 0], [1, 0], [3, 50], [4.5, 50], [6, 50]];
    for (const cadence of [30, 60, 120]) {
      const { reps, interrompu } = mesurer(deadlift, { cadence, saut: [4.5, 45] });
      egal(reps.length, 1, `reps à ${cadence} i/s`);
      proche(reps[0].amplitude, 0.5, 0.01, `course à ${cadence} i/s`);
      proche(reps[0].vitesseMoyenne, 0.26, 0.02, `vitesse à ${cadence} i/s`);
      proche(interrompu, 4.5, 0.05, `suivi arrêté à ${cadence} i/s`);
    }
  },

  'Vidéo : une barre qui retombe vite et rebondit n’arrête pas le suivi': () => {
    // Descente jusqu'à 3 m/s, rebond de 12 cm, puis une 2e rep ; la 1re image est mal calée (4 cm)
    const serie = [[0, 0], [1, 0], [2.5, 50], [3, 50], [3.26, 0], [3.36, 12], [3.46, 0], [5, 0], [6.5, 50], [7.5, 50]];
    for (const cadence of [30, 60, 120]) {
      const { reps, interrompu } = mesurer(serie, { cadence, premiereImage: 4 });
      egal([reps.length, interrompu], [2, null], `reps et arrêt à ${cadence} i/s`);
    }
  },

  // Bug 4 (v25) : au deadlift, la barre monte de quelques millimètres (mise en tension), marque un
  // temps, puis décolle. L'app ne comptait qu'à partir du décollage : vitesse trop haute.
  'Vidéo : la rep commence à la mise en tension de la barre': () => {
    for (const cadence of [30, 60, 120]) {
      const { reps: [rep] } = mesurer([[0, 0], [1, 0], [1.1, 0.8], [1.2, 0.8], [2.4, 50], [3.5, 50]], { cadence });
      proche(rep.debut, 1, 0.05, `début à ${cadence} i/s`);
      proche(rep.vitesseMoyenne, 0.36, 0.02, `vitesse à ${cadence} i/s`);
    }
  },

  'Vidéo : au bench, une barre qui bouge à peine pendant la pause n’avance pas le début': () => {
    // La barre s'enfonce de 3 mm pendant la pause, puis part vraiment à 3 s
    const { reps: [rep] } = mesurer([[0, 22], [1, 22], [2, 0.3], [2.5, 0], [2.9, 0.3], [3, 0.3], [4.2, 22], [5, 22]]);
    proche(rep.debut, 3, 0.1, 'début');
  },

  // v28 : l'incrustation sur la vidéo
  'Incrustation : une rep est comptée à sa fin, pas à son début': () => {
    const reps = [{ debut: 1, fin: 2.2, vitesseMoyenne: 0.43 }, { debut: 4, fin: 5.5, vitesseMoyenne: 0.38 }];
    const vu = (temps) => { const { faites, total, rep } = etatALInstant(reps, temps); return [faites, total, rep?.vitesseMoyenne ?? null]; };
    egal(vu(0), [0, 2, null], 'avant la série');
    egal(vu(1.5), [0, 2, null], 'pendant la 1re montée');
    egal(vu(2.2), [1, 2, 0.43], 'à la fin de la 1re rep');
    egal(vu(5.4), [1, 2, 0.43], 'pendant la 2e montée');
    egal(vu(9), [2, 2, 0.38], 'après la série');
  },

  'Incrustation : la trajectoire repart à chaque rep, au squat comme au deadlift': () => {
    const squat = mesurer([[0, 50], [1, 50], [2, 0], [3.2, 50], [4.5, 50], [5.5, 0], [6.7, 50], [7.5, 50]]);
    const departsSquat = departsDesPassages(squat.trajectoire, squat.reps);
    egal(departsSquat.length, 2, 'squat : passages');
    proche(departsSquat[1], 4.6, 0.25, 'squat : 2e passage au début de la 2e descente');
    const deadlift = mesurer([[0, 0], [1, 0], [2.2, 50], [3, 50], [3.8, 0], [5, 0], [6.2, 50], [7, 50]]);
    const departsDeadlift = departsDesPassages(deadlift.trajectoire, deadlift.reps);
    egal(departsDeadlift.length, 2, 'deadlift : passages');
    proche(departsDeadlift[1], deadlift.reps[1].debut, 0.01, 'deadlift : 2e passage au début de la 2e montée');
  },

  'Incrustation : le panneau change de côté pour ne pas cacher le disque': () => {
    const chemin = (x, y) => ({ t: [0, 1], x: [x, x], y: [y, y - 200] });
    const disque = { a: 60, b: 55 };
    egal(coteDuPanneau(chemin(240, 500), disque, 480, 854), 'gauche', 'disque au milieu');
    egal(coteDuPanneau(chemin(100, 760), disque, 480, 854), 'droite', 'disque en bas à gauche');
    egal(coteDuPanneau(chemin(380, 760), disque, 480, 854), 'gauche', 'disque en bas à droite');
  },

  'Incrustation : la charge de la série est écrite, et rien si elle n’est pas notée': () => {
    const textes = (charge) => {
      const ctx = document.createElement('canvas').getContext('2d');
      const ecrits = [];
      ctx.fillText = (texte) => ecrits.push(texte);
      const reps = [{ debut: 1, fin: 2, vitesseMoyenne: 0.43 }];
      dessinerIncrustation(ctx, 480, 854, 3, { reps, cote: 'gauche', charge }, { rouge: 'red', trait: 'pink', craie: 'white', noir: 'black' });
      return ecrits;
    };
    egal(textes(92.5), ['Reps', '1', '/1', 'Vitesse moyenne', '0,43', 'm/s', '92,5 kg', 'FA', 'IT'], 'charge notée');
    egal(textes(null), ['Reps', '1', '/1', 'Vitesse moyenne', '0,43', 'm/s', 'FA', 'IT'], 'charge non notée');
  },

  'Vidéo créée : jamais plus de 1080p, côtés pairs': () => {
    egal(tailleDeSortie(2160, 3840), { l: 1080, h: 1920 }, '4K debout');
    egal(tailleDeSortie(1920, 1080), { l: 1920, h: 1080 }, '1080p couché');
    egal(tailleDeSortie(480, 853), { l: 480, h: 854 }, 'petite vidéo');
  },

  'Vidéo créée : images, instants et son se relisent à l’identique': async () => {
    const octets = (n, taille) => Uint8Array.from({ length: taille }, (_, i) => (n * 31 + i) % 256);
    // 3 s d'images à 30 i/s, dont deux rendues dans le désordre par l'encodeur, et 3 s de son
    const images = Array.from({ length: 90 }, (_, i) => ({ donnees: octets(i, 40 + i), temps: i / 30, cle: i % 60 === 0 }));
    [images[4], images[5]] = [images[5], images[4]];
    const morceaux = Array.from({ length: 141 }, (_, i) => ({ donnees: octets(i, 20 + (i % 7)), duree: 1024 }));
    const fichier = ecrireMp4({
      video: { largeur: 1080, hauteur: 1920, description: Uint8Array.of(1, 0x64, 0, 0x2a, 255, 225, 0), images, duree: 3 },
      son: { esds: octets(3, 30), canaux: 2, frequence: 48000, morceaux, saut: 1024, attente: 0, duree: 2.98 },
    });
    const { video, son } = await lireMp4(fichier);
    egal([video.codec, video.largeur, video.hauteur, video.rotation], ['avc1.64002a', 1080, 1920, 0], 'réglages');
    egal(video.echantillons.map((e) => Math.round(e.temps * 30)), images.map((image) => Math.round(image.temps * 30)), 'instants');
    egal(video.echantillons.map((e) => e.cle), images.map((image) => image.cle), 'images complètes');
    const lire = lecteurDOctets(fichier);
    for (const i of [0, 4, 5, 89]) egal([...await lire(video.echantillons[i])], [...images[i].donnees], `image ${i}`);
    egal([son.canaux, son.frequence, son.saut, son.echantillons.length], [2, 48000, 1024, 141], 'son');
    egal([...son.esds], [...octets(3, 30)], 'réglages du son');
    for (const i of [0, 70, 140]) egal([...await lire(son.echantillons[i])], [...morceaux[i].donnees], `son ${i}`);
  },

  // Bug 6 (v29) : dans le Safari du simulateur, l'encodeur « haute qualité » se bloque après quelques images,
  // et la création restait figée à 2 %.
  'Vidéo créée : un encodeur qui se bloque est écarté, on prend le suivant': async () => {
    if (!window.VideoEncoder || !window.VideoFrame) return;
    const vrai = window.VideoEncoder;
    const essayes = [];
    window.VideoEncoder = class {
      static isConfigSupported() { return Promise.resolve({ supported: true }); }
      configure({ codec }) { this.codec = codec; essayes.push(codec); }
      encode() { /* rien ne sort */ }
      flush() { return this.codec === 'avc1.64002a' ? new Promise(() => {}) : Promise.resolve(); }
      close() { this.state = 'closed'; }
    };
    try {
      const { codec } = await reglagesDeLEncodeur(1080, 1920);
      egal([codec, essayes], ['avc1.4d002a', ['avc1.64002a', 'avc1.4d002a']], 'encodeur retenu');
    } finally {
      window.VideoEncoder = vrai;
    }
  },

  // v29 : filmer dans l'app. L'iPhone écrit alors la vidéo en tranches, avec un petit sommaire chacune.
  'Film : une vidéo écrite en tranches se lit, et sa copie au propre est identique': async () => {
    const instants = [0, 1, 3, 2, 4, 5, 6, 8, 7, 9];   // ordre du fichier : deux images sont rangées en avance
    const images = instants.map((n, i) => ({ donnees: Uint8Array.from({ length: 30 + i }, (_, k) => (i * 17 + k) % 256), temps: n / 30, cle: i % 5 === 0 }));
    const film = await enTranches(ecrireMp4({
      video: { largeur: 1920, hauteur: 1080, rotation: 90, description: Uint8Array.of(1, 0x64, 0, 0x2a, 255, 225, 0), images, duree: 10 / 30 },
    }), images);
    const propre = await remettreAuPropre(film);
    egal([film, propre].map((f) => f.size > 0), [true, true], 'fichiers');
    for (const [nom, fichier] of [['tranches', film], ['copie', propre]]) {
      const { video } = await lireMp4(fichier);
      egal([video.largeur, video.hauteur, video.rotation], [1920, 1080, 90], `${nom} : image tournée`);
      egal(video.echantillons.map((e) => Math.round(e.temps * 30)), instants, `${nom} : instants`);
      egal(video.echantillons.map((e) => e.cle), images.map((image) => image.cle), `${nom} : images complètes`);
      const lire = lecteurDOctets(fichier);
      for (const i of [0, 4, 5, 9]) egal([...await lire(video.echantillons[i])], [...images[i].donnees], `${nom} : image ${i}`);
    }
    egal((await propre.text()).includes('moof'), false, 'copie sans tranches');
  },

  'Film : 1080p à 60 images/s demandés, et la caméra s’éteint quand on ferme': async () => {
    const appareils = navigator.mediaDevices;
    if (!appareils || !window.MediaRecorder) return;   // page ouverte sans https : pas de caméra à essayer
    const piste = document.createElement('canvas').captureStream(1).getVideoTracks()[0];   // jamais la vraie caméra
    let demande = null;
    const vraie = Object.getOwnPropertyDescriptor(MediaDevices.prototype, 'getUserMedia');
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {
      configurable: true, writable: true, value: async (souhaits) => { demande = souhaits; return new MediaStream([piste]); },
    });
    try {
      const film = filmer();
      while (!demande) await new Promise((suite) => { setTimeout(suite, 10); });
      await new Promise((suite) => { setTimeout(suite, 10); });
      document.querySelector('.camera-fermer').click();
      egal(await film, null, 'fermé sans filmer');
    } finally {
      Object.defineProperty(MediaDevices.prototype, 'getUserMedia', vraie);
    }
    const { width, height, frameRate, facingMode } = demande.video;
    egal([width.ideal, height.ideal, frameRate.ideal, facingMode.ideal], [1920, 1080, 60, 'environment'], 'image demandée');
    egal([piste.readyState, document.querySelector('.camera')], ['ended', null], 'caméra éteinte');
  },

  // Bug 5 (v26) : quand la barre touchait le sol entre deux reps, le suivi glissait sur le bord du disque
  // de derrière et y restait, parfois jusqu'à la fin de la vidéo. Le soubresaut pouvait aussi être pris
  // pour le début de la rep suivante.
  'Vidéo : un soubresaut au contact du sol n’avance pas le début de la rep suivante': () => {
    // Au sol, le suivi passe un instant sous le sol (−6 cm) et remonte d'un coup ; la 2e rep part à 4,3 s
    const serie = [[0, 0], [1, 0], [2.2, 50], [2.6, 50], [3, -6], [3.08, 7], [3.25, 0], [4.3, 0], [6.3, 50], [7, 50]];
    for (const cadence of [30, 60, 120]) {
      const { reps } = mesurer(serie, { cadence });
      egal(reps.length, 2, `reps à ${cadence} i/s`);
      proche(reps[1].debut, 4.3, 0.12, `début de la 2e rep à ${cadence} i/s`);
    }
  },

  'Vidéo : au contact du sol, le suivi reste sur le disque de devant': async () => {
    const { video, cadre, cm } = videoDessinee();
    const suivi = await suivre(video, cadre, { mode: 'image' });
    for (const instant of [2.8, 3.6, 4.35, 5.3]) {
      const i = suivi.t.findIndex((t) => t >= instant);
      proche((suivi.X[i] - cadre.x) / cm, 0, 1, `décalage sur le côté à ${instant} s, en cm`);
    }
    const { reps, interrompu } = resultats(suivi, cadre, 0.45);
    egal([reps.length, interrompu], [2, null], 'reps et arrêt');
    for (const rep of reps) proche(rep.amplitude, 0.5, 0.01, 'course');
  },

  'les lampes s’allument quand toutes les séances de la semaine sont faites, pas avant (v30)': () => {
    const { nouveau, jours } = bloc(70, 75, 80);
    const [semaine] = nouveau.semaines;
    const allumees = () => {
      const page = document.createElement('div');
      page.innerHTML = htmlSemaines(nouveau);
      return [semaineComplete(semaine), page.querySelectorAll('.lampes.on').length, page.querySelectorAll('.batons i:not(.non)').length,
        page.querySelector('[role="img"]').getAttribute('aria-label')];
    };
    egal(allumees(), [false, 0, 0, 'Semaine 1, 0 séance faite sur 3'], 'rien de fait');
    jours[0].dateRealisee = jours[1].dateRealisee = '2030-01-07';
    egal(allumees(), [false, 0, 2, 'Semaine 1, 2 séances faites sur 3'], 'deux séances sur trois');
    cocher(jours[2], jours[2].exercices[0].series[0]);
    egal(semaineComplete(semaine), false, 'troisième séance commencée');
    jours[2].dateRealisee = '2030-01-11';
    egal(allumees(), [true, 1, 3, 'Semaine 1, 3 séances faites sur 3, semaine validée'], 'tout est fait');
    egal(semaineComplete(nouvelleSemaine(2)), false, 'une semaine vide');
  },

  '« Semaine validée » et les questions rendent la main quand on les ferme (v30)': async () => {
    const { nouveau } = bloc(70);
    const ferme = montrerSemaineValidee(nouveau.semaines[0]);
    const boite = document.querySelector('dialog.valide');
    egal([boite.open, boite.querySelector('h2').textContent], [true, 'Semaine\u00a01 validée'], 'écran');
    boite.querySelector('button').click();
    await ferme;
    egal(document.querySelectorAll('dialog').length, 0, 'fenêtres laissées ouvertes');
    for (const [valeur, attendu] of [['ok', true], ['', false]]) {
      const reponse = confirmer({ titre: 'Supprimer <b>ce</b> bloc ?', texte: 'Essai' });
      const question = document.querySelector('dialog');
      egal(question.querySelector('b'), null, 'le titre n’est pas lu comme du HTML');
      const boutons = [...question.querySelectorAll('button')];
      (valeur === 'ok' ? boutons.at(-1) : boutons[0]).click();
      egal(await reponse, attendu, valeur === 'ok' ? 'valider' : 'annuler');
    }
  },

  'les noms et les charges restent du texte, même avec des signes HTML (v30)': () => {
    egal(petiteUnite('133,2 kg'), '133,2\u00a0<small>kg</small>', 'unité');
    egal(petiteUnite('0,46 m/s'), '0,46\u00a0<small>m/s</small>', 'vitesse');
    egal(petiteUnite('<i>–'), '&lt;i&gt;–', 'sans unité');
    egal(htmlNom('J1 – Squat/<b>Bench'), 'J1\u00a0–\u00a0Squat/<wbr>&lt;b&gt;Bench', 'nom de séance');
  },

  'mise à jour : chaque version a ses propres adresses de fichiers (v31)': async () => {
    const lire = async (chemin) => (await fetch(new URL(`../${chemin}`, import.meta.url))).text();
    // sw.js n'est pas un module : on l'exécute ici sans l'installer
    const { VERSION, adressesDeLaVersion } = new Function('self', `${await lire('sw.js')}; return { VERSION, adressesDeLaVersion };`)({ location, addEventListener() {} });
    const page = new DOMParser().parseFromString(adressesDeLaVersion(await lire('index.html')), 'text/html');

    const adresses = [...page.querySelectorAll('link[rel="stylesheet"], script[src]')].map((e) => e.getAttribute('href') ?? e.getAttribute('src'));
    egal(adresses.length, 8, 'styles et scripts de la page');
    egal(adresses.filter((adresse) => !adresse.endsWith(`?${VERSION}`)), [], 'adresses sans version');

    // Les fichiers importés par d'autres fichiers, y compris ceux chargés au premier usage
    const carte = page.querySelector('script');
    egal(carte.type, 'importmap', 'premier script de la page');
    const { imports } = JSON.parse(carte.textContent);
    const modules = new Set(['app.js', 'pwa.js']);
    for (const nom of modules) {
      for (const [, importe] of (await lire(`js/${nom}`)).matchAll(/(?:from |\()'\.\/([\w-]+\.js)'/g)) modules.add(importe);
    }
    egal(modules.has('vbt-video.js'), true, 'modules chargés au premier usage suivis');
    egal([...modules].filter((nom) => imports[`./js/${nom}`] !== `./js/${nom}?${VERSION}`), [], 'modules sans version');
  },

  'écran d’accueil : le logo est dans la page, pas à télécharger (v32)': async () => {
    const lire = (chemin) => fetch(new URL(`../${chemin}`, import.meta.url));
    const { logoDansLaPage } = new Function('self', `${await (await lire('sw.js')).text()}; return { logoDansLaPage };`)({ location, addEventListener() {} });
    const fichier = new Uint8Array(await (await lire('icons/apple-touch-icon.png')).arrayBuffer());
    const page = new DOMParser().parseFromString(logoDansLaPage(await (await lire('index.html')).text(), fichier), 'text/html');

    const adresse = page.querySelector('link[rel="apple-touch-icon"]').getAttribute('href');
    egal(adresse.slice(0, 22), 'data:image/png;base64,', 'adresse du logo');
    egal(Array.from(atob(adresse.slice(22)), (c) => c.charCodeAt(0)), [...fichier], 'image identique au fichier');
  },
};

/** La même vidéo, écrite en deux tranches de cinq images, comme quand l'iPhone filme dans une page. */
async function enTranches(fichier, images) {
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const boite = (nom, ...contenus) => [...u32(contenus.flat().length + 8), ...new TextEncoder().encode(nom), ...contenus.flat()];
  const octets = new Uint8Array(await fichier.arrayBuffer());
  const vue = new DataView(octets.buffer);
  const debut = vue.getUint32(0);
  const sommaire = octets.slice(debut, debut + vue.getUint32(debut));
  // Le grand sommaire ne liste plus aucune image
  const texte = [...sommaire].map((o) => String.fromCharCode(o)).join('');
  for (const nom of ['stts', 'ctts', 'stss', 'stsc', 'stco', 'stsz']) {
    const p = texte.indexOf(nom) + (nom === 'stsz' ? 12 : 8);
    sommaire.fill(0, p, p + 4);
  }
  const duree = 3000;   // 1/30 s, en 90 000es de seconde : écrite une fois pour toute la piste (trex)
  const habituels = boite('mvex', boite('trex', u32(0), u32(1), u32(1), u32(duree), u32(0), u32(0)));
  const tranches = [0, 5].flatMap((premier) => {
    const lot = images.slice(premier, premier + 5);
    const lignes = lot.flatMap((image, i) => [
      ...u32(image.donnees.length),
      ...u32(image.cle ? 0x02000000 : 0x01010000),
      ...u32(Math.round(image.temps * 90000) - (premier + i) * duree),
    ]);
    const moof = (ecart) => boite('moof', boite('mfhd', u32(0), u32(1 + premier)), boite('traf',
      boite('tfhd', u32(0x020000), u32(1)),
      boite('tfdt', u32(0), u32(premier * duree)),
      boite('trun', u32(0x01000e01), u32(lot.length), u32(ecart), lignes)));
    return [...moof(moof(0).length + 8), ...boite('mdat', ...lot.map((image) => [...image.donnees]))];
  });
  return new Blob([octets.slice(0, debut), Uint8Array.from(boite('moov', [...sommaire.slice(8)], habituels)), Uint8Array.from(tranches)], { type: 'video/mp4' });
}

export async function lancerTests() {
  const resultatsDesTests = [];
  for (const [nom, test] of Object.entries(TESTS)) {
    try {
      await test();
      resultatsDesTests.push({ nom, erreur: null });
    } catch (erreur) {
      resultatsDesTests.push({ nom, erreur: erreur.message });
    }
  }
  return resultatsDesTests;
}
