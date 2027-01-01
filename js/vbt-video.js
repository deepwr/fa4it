// FA 4 IT — js/vbt-video.js
// La vidéo de la série avec, par-dessus, la vitesse de chaque rep, le compteur de reps,
// la charge, le logo FA4IT et, au choix, la trajectoire de la barre (v28).
//   dessinerIncrustation : le même dessin sert à revoir la série dans l'app et à créer la vidéo ;
//   creerVideo           : refait la vidéo image par image, avec ce dessin et le son d'origine.
// Tout se passe sur l'appareil : la vidéo n'est jamais envoyée.

import { lireMp4, ecrireMp4, lecteurDOctets } from './mp4.js';
import { allerA, estimerCadence } from './vbt-analyse.js';
import { formaterNombre } from './ui.js';
import { TRACE_4 } from './dessins.js';

/* ==========================================================================
   1. Ce qu'il faut montrer à un instant donné (sans dessin : voir tests/)
   ========================================================================== */

/**
 * Compteur et vitesse à l'instant « temps ». Une rep n'est comptée, et sa vitesse affichée,
 * qu'une fois finie (barre arrêtée en haut), pas dès son début.
 * Renvoie { faites, total, rep (la dernière finie, ou null), depuis (secondes depuis sa fin) }.
 */
export function etatALInstant(reps, temps) {
  const finies = reps.filter((rep) => rep.fin <= temps);
  const rep = finies.at(-1) ?? null;
  return { faites: finies.length, total: reps.length, rep, depuis: rep ? temps - rep.fin : 0 };
}

/**
 * Instants où la trajectoire repart de zéro : une rep à la fois, sinon les lignes se superposent.
 * Barre qui descend d'abord (squat, bench) : au début de chaque descente ;
 * barre qui part du sol (deadlift) : au début de chaque montée.
 */
export function departsDesPassages(trajectoire, reps) {
  const { t, y } = trajectoire;   // y descend vers le bas de l'image
  if (reps.length === 0 || t.length === 0) return [t[0] ?? 0];
  const hauteurA = (temps) => y[Math.max(0, t.findLastIndex((ti) => ti <= temps))];
  const course = hauteurA(reps[0].debut) - hauteurA(reps[0].fin);
  const partDuHaut = hauteurA(reps[0].debut) - y[0] > course / 2;
  const departs = [t[0]];
  for (let k = 1; k < reps.length; k += 1) {
    if (!partDuHaut) { departs.push(reps[k].debut); continue; }
    // Dernier instant où la barre était encore en haut (à 5 % de la course près) avant de redescendre
    const haut = hauteurA(reps[k - 1].fin);
    let i = t.findLastIndex((ti) => ti <= reps[k].debut);
    while (i > 0 && t[i] > reps[k - 1].fin && y[i] - haut > 0.05 * course) i -= 1;
    departs.push(t[i]);
  }
  return departs;
}

/** À droite si la barre passe dans le coin bas gauche de l'image et pas dans le coin bas droit. */
export function coteDuPanneau(trajectoire, disque, l, h) {
  const { largeur, hauteur, marge } = mesuresDuPanneau(l, h);
  const passe = (x0, x1) => trajectoire.t.some((_, i) => trajectoire.x[i] + disque.b > x0 && trajectoire.x[i] - disque.b < x1
    && trajectoire.y[i] + disque.a > h - marge - hauteur);
  return passe(0, marge + largeur) && !passe(l - marge - largeur, l) ? 'droite' : 'gauche';
}

/* ==========================================================================
   2. Le dessin
   ========================================================================== */

const POLICE = 'Archivo, -apple-system, BlinkMacSystemFont, system-ui, sans-serif';

/**
 * Une toile dont les textes sont en lettres larges, comme les nombres de l'app. Safari prend la largeur
 * des lettres dans le style de la toile, et seulement si elle est dans la page : on l'y met, invisible.
 */
function toileLarge(l, h) {
  const toile = document.createElement('canvas');
  toile.width = l;
  toile.height = h;
  toile.className = 'labo-toile-cachee';
  toile.setAttribute('aria-hidden', 'true');
  document.body.append(toile);
  return toile;
}

/** Tailles du panneau ; « u » vaut un centième du petit côté de l'image. */
function mesuresDuPanneau(l, h) {
  const u = Math.min(l, h) / 100;
  return { u, marge: 4 * u, compteur: 16 * u, largeur: 56 * u, cases: 16 * u, hauteur: 23.5 * u };
}

const ecrireVitesse = (rep) => `${rep.douteuse ? '≈' : ''}${rep.vitesseMoyenne.toFixed(2).replace('.', ',')}`;

/**
 * Dessine l'incrustation sur une image de l × h pixels, à l'instant « temps ».
 * donnees  : { reps, trajectoire, departs, cote, largeur, charge } — « largeur » : celle de l'image d'analyse,
 *            dans laquelle sont exprimés les points de la trajectoire ; « charge » : en kg, ou null ;
 * couleurs : { rouge, trait, craie, noir } — « trait » : la montée de la barre, un rouge plus clair.
 */
export function dessinerIncrustation(ctx, l, h, temps, donnees, couleurs, { avecTrajectoire = true } = {}) {
  if (avecTrajectoire && donnees.trajectoire) dessinerTrajectoire(ctx, l, temps, donnees, couleurs);
  dessinerPanneau(ctx, l, h, etatALInstant(donnees.reps, temps), donnees, couleurs);
}

/** Trajectoire de la rep en cours : blanc = descente, rouge = montée. */
function dessinerTrajectoire(ctx, l, temps, { trajectoire, departs, largeur }, couleurs) {
  const { t, x, y, montee } = trajectoire;
  const depart = departs.findLast((d) => d <= temps);
  if (depart === undefined) return;
  const e = l / largeur;
  const epaisseur = l / 90;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Un contour foncé dessous, pour que la ligne se voie aussi sur un mur blanc
  for (const contour of [true, false]) {
    ctx.lineWidth = contour ? epaisseur * 1.6 : epaisseur;
    ctx.globalAlpha = contour ? 0.45 : 1;
    let i = Math.max(1, t.findIndex((ti) => ti >= depart) + 1);
    while (i < t.length && t[i] <= temps) {
      const sens = montee[i];
      ctx.strokeStyle = contour ? couleurs.noir : couleurs[sens ? 'trait' : 'craie'];
      ctx.beginPath();
      ctx.moveTo(x[i - 1] * e, y[i - 1] * e);
      while (i < t.length && t[i] <= temps && montee[i] === sens) {
        ctx.lineTo(x[i] * e, y[i] * e);
        i += 1;
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Le panneau : compteur de reps sur fond rouge, vitesse de la dernière rep ; dessous, le logo et la charge. */
function dessinerPanneau(ctx, l, h, { faites, total, rep, depuis }, { cote, charge }, couleurs) {
  const { u, marge, compteur, largeur, cases, hauteur } = mesuresDuPanneau(l, h);
  // La nouvelle valeur arrive un peu plus grande, puis se pose (0,3 s)
  const elan = rep && depuis < 0.3 ? 1 + 0.12 * (1 - depuis / 0.3) ** 2 : 1;
  ctx.save();
  // Suite de textes [texte, taille, graisse] sur une même ligne, resserrée si elle dépasse « place » ;
  // le premier est grossi (élan), les suivants s'écartent d'autant
  const ecrire = (x, y, place, textes, grossir = 1) => {
    const police = (taille, graisse) => { ctx.font = `${graisse} ${taille}px ${POLICE}`; };
    const blanc = 1.1 * u;
    const tailles = textes.map(([, taille], i) => (i === 0 ? taille * grossir : taille));
    const largeurs = textes.map(([texte, , graisse], i) => {
      police(tailles[i], graisse);
      return ctx.measureText(texte).width;
    });
    const e = Math.min(1, (place - blanc * (textes.length - 1)) / largeurs.reduce((a, b) => a + b, 0));
    let p = x;
    textes.forEach(([texte, , graisse], i) => {
      police(tailles[i] * e, graisse);
      ctx.fillText(texte, p, y);
      p += largeurs[i] * e + blanc;
    });
  };
  if ('fontStretch' in ctx) ctx.fontStretch = 'semi-expanded';   // les navigateurs qui le proposent
  ctx.translate(cote === 'droite' ? l - marge - largeur : marge, h - marge - hauteur);
  ctx.beginPath();
  ctx.roundRect(0, 0, largeur, hauteur, 5 * u);
  ctx.clip();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = couleurs.noir;
  ctx.fillRect(0, 0, largeur, hauteur);
  ctx.globalAlpha = 1;
  ctx.fillStyle = couleurs.rouge;
  ctx.fillRect(0, 0, compteur, cases);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = couleurs.craie;

  // Compteur « 2/5 » : le nombre de reps finies, en grand
  const bord = 2.6 * u;
  const base = 13.3 * u;
  ecrire(bord + 0.4 * u, 5 * u, compteur - 2 * bord, [['Reps', 3.3 * u, 600]]);
  ecrire(bord, base, compteur - 2 * bord, [[String(faites), 8.8 * u, 900], [`/${total}`, 4.6 * u, 700]], elan);

  // Vitesse moyenne de la dernière rep finie
  const x = compteur + 2.4 * u;
  const place = largeur - x - bord;
  ecrire(x, 5 * u, place, [['Vitesse moyenne', 3.3 * u, 600]]);
  if (rep) {
    ecrire(x, base, place, [[ecrireVitesse(rep), 8.8 * u, 900], ['m/s', 4.4 * u, 700]], elan);
  } else {
    ctx.globalAlpha = 0.5;
    ctx.fillRect(x, base - 3.8 * u, 5 * u, 0.9 * u);   // tiret : pas encore de vitesse
    ctx.globalAlpha = 1;
  }

  // Charge de la série, à droite du logo (rien si elle n'est pas notée)
  const ligne = cases + 5.2 * u;
  if (charge) {
    const texte = `${formaterNombre(charge)} kg`;
    ctx.font = `750 ${4.4 * u}px ${POLICE}`;
    ctx.fillText(texte, largeur - bord - ctx.measureText(texte).width, ligne);
  }
  dessinerLogo(ctx, bord, ligne, 3.9 * u, couleurs);
  ctx.restore();
}

/** Le logo FA4IT : les lettres, et le 4 sur son disque rouge (les mêmes tracés que dans js/dessins.js). */
function dessinerLogo(ctx, x, y, taille, couleurs) {
  ctx.font = `900 ${taille}px ${POLICE}`;
  ctx.fillStyle = couleurs.craie;
  ctx.fillText('FA', x, y);
  const disque = { x: x + ctx.measureText('FA').width + 0.08 * taille, cote: 1.1 * taille };
  ctx.fillText('IT', disque.x + disque.cote + 0.08 * taille, y);
  ctx.save();
  ctx.translate(disque.x, y - 0.35 * taille - disque.cote / 2);   // centré sur la hauteur des lettres
  ctx.scale(disque.cote / 100, disque.cote / 100);
  ctx.fillStyle = couleurs.rouge;
  ctx.beginPath();
  ctx.arc(50, 50, 50, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = couleurs.craie;
  ctx.fill(new Path2D(TRACE_4), 'evenodd');
  ctx.restore();
}

/* ==========================================================================
   3. Lire les images de la vidéo d'origine
   ========================================================================== */

/**
 * Vrai si cet appareil sait décoder les images du fichier une à une. Pas pour une vidéo HDR : Safari
 * ne convertit pas ses couleurs dans ce cas (elles seraient ternes), alors que le lecteur le fait.
 */
async function saitDecoder({ codec, description, largeur, hauteur, hdr }) {
  if (hdr || !('VideoDecoder' in window)) return false;
  const reponse = await VideoDecoder.isConfigSupported({ codec, description, codedWidth: largeur, codedHeight: hauteur }).catch(() => null);
  return Boolean(reponse?.supported);
}

/** Les images du fichier, décodées dans l'ordre : { temps, duree, image }. Chaque image est à fermer après usage. */
async function* imagesDecodees(fichier, piste) {
  const { codec, description, largeur, hauteur, echantillons, fin } = piste;
  const lire = lecteurDOctets(fichier);
  const pretes = [];
  let erreur = null;
  let fini = false;
  let reveiller = () => {};
  const decodeur = new VideoDecoder({
    output: (image) => { pretes.push(image); reveiller(); },
    error: (e) => { erreur = e; reveiller(); },
  });
  decodeur.ondequeue = () => reveiller();
  const attendre = () => new Promise((resoudre) => { reveiller = resoudre; setTimeout(resoudre, 50); });
  // Le décodeur ne garde que des millionièmes de seconde : on retrouve l'instant exact par ce numéro
  const parNumero = new Map();
  try {
    decodeur.configure({ codec, description, codedWidth: largeur, codedHeight: hauteur });
    let i = 0;
    while (!erreur) {
      if (pretes.length > 0) {
        const image = pretes.shift();
        const { temps, duree } = parNumero.get(image.timestamp);
        parNumero.delete(image.timestamp);
        // Hors du montage (début ou fin coupés dans Photos) : décodée, mais pas montrée
        if (temps + duree > 1e-4 && temps < fin - 1e-4) yield { temps: Math.max(0, temps), duree, image };
        else image.close();
      } else if (i < echantillons.length && decodeur.decodeQueueSize < 8) {
        const e = echantillons[i];
        i += 1;
        const numero = Math.round(e.temps * 1e6);
        parNumero.set(numero, e);
        decodeur.decode(new EncodedVideoChunk({ type: e.cle ? 'key' : 'delta', timestamp: numero, data: await lire(e) }));
        if (i === echantillons.length) decodeur.flush().then(() => { fini = true; reveiller(); }, (e2) => { erreur = e2; reveiller(); });
      } else if (fini) {
        return;
      } else {
        await attendre();
      }
    }
    throw erreur;
  } finally {
    pretes.forEach((image) => image.close());
    if (decodeur.state !== 'closed') decodeur.close();
  }
}

/** Plus lent, si le fichier ne se laisse pas décoder (ou s'il est HDR) : le lecteur avance image par image. */
async function* imagesDuLecteur(video) {
  const cadence = await estimerCadence(video, 0);
  const pas = 1 / Math.min(cadence, 60);
  for (let k = 0; k * pas < video.duration - pas / 2; k += 1) {
    await allerA(video, k * pas + pas / 4);
    yield { temps: k * pas, duree: pas, image: null };
  }
}

/* ==========================================================================
   4. Créer la vidéo
   ========================================================================== */

const IMAGES_PAR_SECONDE = 60;   // au plus : une vidéo filmée à 120 i/s garde une image sur deux
const PETIT_COTE = 1080;         // au plus : une vidéo 4K est ramenée en 1080p

/** Taille de la vidéo créée (côtés pairs, exigés par le format). */
export function tailleDeSortie(largeur, hauteur) {
  const e = Math.min(1, PETIT_COTE / Math.min(largeur, hauteur));
  return { l: 2 * Math.round((largeur * e) / 2), h: 2 * Math.round((hauteur * e) / 2) };
}

/**
 * Vrai si l'encodeur va au bout de 12 images (v29) : dans certains Safari, il se dit prêt, puis se bloque dès
 * qu'il en a plus de quatre en attente. La création resterait figée au début.
 */
async function encodeurRepond(reglages) {
  const encodeur = new VideoEncoder({ output: () => {}, error: () => {} });
  try {
    encodeur.configure(reglages);
    const toile = document.createElement('canvas');
    Object.assign(toile, { width: reglages.width, height: reglages.height });
    toile.getContext('2d').fillRect(0, 0, 1, 1);
    for (let i = 0; i < 12; i += 1) {
      const image = new VideoFrame(toile, { timestamp: Math.round((i * 1e6) / IMAGES_PAR_SECONDE) });
      encodeur.encode(image, { keyFrame: i === 0 });
      image.close();
    }
    return await Promise.race([
      encodeur.flush().then(() => true),
      new Promise((suite) => { setTimeout(() => suite(false), 2000); }),
    ]);
  } catch {
    return false;
  } finally {
    if (encodeur.state !== 'closed') encodeur.close();
  }
}

/** Réglages de l'encodeur : H.264, lu partout (Photos, WhatsApp, Instagram…). */
export async function reglagesDeLEncodeur(l, h) {
  // 16 Mbit/s en 1080p : proche de l'original d'un iPhone
  const bitrate = Math.round(Math.max(5e6, 16e6 * ((l * h) / (1080 * 1920))));
  for (const codec of ['avc1.64002a', 'avc1.4d002a', 'avc1.42e02a']) {
    const reglages = { codec, width: l, height: h, bitrate, framerate: IMAGES_PAR_SECONDE, avc: { format: 'avc' } };
    const reponse = await VideoEncoder.isConfigSupported(reglages).catch(() => null);
    if (reponse?.supported && await encodeurRepond(reglages)) return reglages;
  }
  throw new Error('Cet appareil ne sait pas créer la vidéo.');
}

/** Le son d'origine, copié tel quel. */
async function copierSon(fichier, son) {
  if (!son) return null;
  const lire = lecteurDOctets(fichier);
  const morceaux = [];
  for (const e of son.echantillons) morceaux.push({ donnees: await lire(e), duree: Math.round(e.duree * son.frequence) });
  const total = son.echantillons.reduce((somme, e) => somme + e.duree, 0) - son.saut / son.frequence;
  return { ...son, morceaux, duree: Math.min(total, son.fin - son.attente) };
}

/**
 * Crée la vidéo avec l'incrustation. Renvoie { fichier (Blob MP4), sonPerdu }, ou null si on l'a arrêtée.
 * fichier  : la vidéo d'origine ; video : le lecteur où elle est chargée ;
 * dessiner : (ctx, l, h, temps) => dessine l'incrustation ;
 * jusquA   : si la vidéo s'arrête avant cet instant, sa dernière image est prolongée (dernière vitesse lisible) ;
 * avancer  : (part de 0 à 1) ; arret : () => vrai pour abandonner.
 */
export async function creerVideo({ fichier, video, dessiner, jusquA = 0, avancer = () => {}, arret = () => false }) {
  if (!('VideoEncoder' in window)) throw new Error('Cet appareil ne sait pas créer la vidéo : mettez iOS à jour.');
  const contenu = await lireMp4(fichier).catch(() => null);
  const { l, h } = tailleDeSortie(video.videoWidth, video.videoHeight);
  const reglages = await reglagesDeLEncodeur(l, h);
  const essai = { video, dessiner, jusquA, avancer, arret, l, h, reglages };
  let resultat = null;
  if (contenu && await saitDecoder(contenu.video)) {
    try {
      resultat = await encoder({ ...essai, images: imagesDecodees(fichier, contenu.video), rotation: contenu.video.rotation });
    } catch (erreur) {
      if (document.hidden) throw erreur;
      console.warn('Décodage direct impossible, on passe par le lecteur :', erreur);
    }
  }
  if (!resultat && !arret()) resultat = await encoder({ ...essai, images: imagesDuLecteur(video), rotation: 0 });
  if (!resultat || arret()) return null;
  const son = await copierSon(fichier, contenu?.son).catch(() => null);
  // Une vidéo filmée sans son n'a rien perdu
  return { fichier: ecrireMp4({ video: resultat, son }), sonPerdu: !son && contenu?.sonore !== false };
}

/** Dessine et compresse toutes les images. Renvoie de quoi écrire la piste vidéo, ou null si on l'a arrêtée. */
async function encoder({ video, images, rotation, dessiner, jusquA, avancer, arret, l, h, reglages }) {
  const toile = toileLarge(l, h);
  const ctx = toile.getContext('2d', { alpha: false });
  const produites = [];
  let description = null;
  let erreur = null;
  let reveiller = () => {};
  const encodeur = new VideoEncoder({
    output: (morceau, meta) => {
      const donnees = new Uint8Array(morceau.byteLength);
      morceau.copyTo(donnees);
      produites.push({ donnees, temps: morceau.timestamp / 1e6, cle: morceau.type === 'key' });
      if (meta?.decoderConfig?.description) description ??= new Uint8Array(meta.decoderConfig.description.slice(0));
      reveiller();
    },
    error: (e) => { erreur = e; reveiller(); },
  });
  let fin = 0;
  let derniere = -Infinity;      // instant de la dernière image gardée
  let derniereCle = -Infinity;   // une image complète toutes les 2 s, pour avancer vite dans la vidéo
  let pause = performance.now();
  /** Ajoute l'incrustation à l'image qui est sur la toile, et l'envoie à l'encodeur. */
  const envoyer = async (temps) => {
    dessiner(ctx, l, h, temps);
    const cle = temps - derniereCle >= 2;
    if (cle) derniereCle = temps;
    const rendue = new VideoFrame(toile, { timestamp: Math.round(temps * 1e6) });
    encodeur.encode(rendue, { keyFrame: cle });
    rendue.close();
    avancer(Math.min(1, temps / video.duration));
    if (performance.now() - pause > 60) {   // laisse l'écran se redessiner et le bouton « Arrêter » répondre
      await new Promise((resoudre) => setTimeout(resoudre, 0));
      pause = performance.now();
    }
    while (encodeur.encodeQueueSize > 4 && !erreur) {
      await new Promise((resoudre) => { reveiller = resoudre; setTimeout(resoudre, 50); });
    }
  };
  // Copie de la dernière image, sans l'incrustation, si elle doit être prolongée
  const aProlonger = jusquA > video.duration ? document.createElement('canvas') : null;
  if (aProlonger) Object.assign(aProlonger, { width: l, height: h });
  try {
    encodeur.configure(reglages);
    for await (const { temps, duree, image } of images) {
      try {
        if (arret()) return null;
        if (erreur) throw erreur;
        fin = temps + duree;
        if (temps - derniere < 1 / IMAGES_PAR_SECONDE - 0.002) continue;
        derniere = temps;
        if (image) {
          // Un iPhone filme « couché » et note de combien tourner l'image
          const debout = rotation % 180 === 0;
          const [lx, hx] = debout ? [l, h] : [h, l];
          ctx.save();
          ctx.translate(l / 2, h / 2);
          ctx.rotate((rotation * Math.PI) / 180);
          ctx.drawImage(image, -lx / 2, -hx / 2, lx, hx);
          ctx.restore();
        } else {
          ctx.drawImage(video, 0, 0, l, h);
        }
        if (video.duration - temps < 0.5) aProlonger?.getContext('2d').drawImage(toile, 0, 0);
        await envoyer(temps);
      } finally {
        image?.close();
      }
    }
    for (; aProlonger && fin < jusquA && !arret() && !erreur; fin += 1 / 30) {
      ctx.drawImage(aProlonger, 0, 0);
      await envoyer(fin);
    }
    if (arret()) return null;
    await encodeur.flush();
    if (erreur) throw erreur;
    if (!description || produites.length === 0) throw new Error('La vidéo créée est vide.');
    return { largeur: l, hauteur: h, description, images: produites, duree: fin };
  } finally {
    toile.remove();
    if (encodeur.state !== 'closed') encodeur.close();
  }
}
