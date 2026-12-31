// FA 4 IT — js/mp4.js
// Lire et écrire un fichier vidéo MP4 ou MOV, sans bibliothèque ni internet (v28).
// Un tel fichier est une suite de « boîtes » emboîtées : une taille, un nom de 4 lettres, un contenu.
//   mdat : les images et le son compressés, bout à bout ;
//   moov : le sommaire (où commence chaque image, à quel instant l'afficher, comment la décoder…) ;
//   moof : un petit sommaire par tranche de vidéo, à la place des listes du grand, quand le fichier est
//          écrit au fur et à mesure (vidéos filmées dans l'app, v29).
//
//   lireMp4(fichier)          → la piste vidéo et la piste son, image par image ;
//   lecteurDOctets(fichier)   → lit les images dans le fichier, par gros morceaux ;
//   ecrireMp4({ video, son }) → un nouveau fichier MP4 (vidéo H.264, son AAC) ;
//   remettreAuPropre(fichier) → la même vidéo, avec un seul sommaire : elle se lit et s'enregistre partout.

/* ==========================================================================
   1. Lire
   ========================================================================== */

const nomDe = (vue, p) => String.fromCharCode(vue.getUint8(p), vue.getUint8(p + 1), vue.getUint8(p + 2), vue.getUint8(p + 3));

/** Les boîtes rangées entre deux positions : { nom, debut, fin } (début et fin du contenu). */
function boites(vue, debut, fin) {
  const liste = [];
  let p = debut;
  while (p + 8 <= fin) {
    let taille = vue.getUint32(p);
    let entete = 8;
    if (taille === 1) { taille = Number(vue.getBigUint64(p + 8)); entete = 16; }
    if (taille === 0) taille = fin - p;   // « jusqu'à la fin »
    if (taille < entete) break;
    liste.push({ nom: nomDe(vue, p + 4), debut: p + entete, fin: Math.min(fin, p + taille) });
    p += taille;
  }
  return liste;
}

/** Descend de boîte en boîte : trouver(vue, piste, 'mdia', 'minf', 'stbl'). */
function trouver(vue, depart, ...noms) {
  return noms.reduce((b, nom) => b && boites(vue, b.debut, b.fin).find((x) => x.nom === nom), depart);
}

/**
 * Le sommaire (moov), qui peut être au début ou à la fin du fichier, et les petits sommaires (moof), avec
 * leur position : { moov, tranches: [{ vue, position }] }.
 */
async function lireSommaires(fichier) {
  let moov = null;
  const tranches = [];
  let p = 0;
  while (p + 8 <= fichier.size) {
    const vue = new DataView(await fichier.slice(p, p + 16).arrayBuffer());
    let taille = vue.getUint32(0);
    if (taille === 1) taille = Number(vue.getBigUint64(8));
    if (taille === 0) taille = fichier.size - p;
    if (taille < 8) break;
    const nom = nomDe(vue, 4);
    if (nom === 'moov' || nom === 'moof') {
      const contenu = new DataView(await fichier.slice(p, p + taille).arrayBuffer());
      if (nom === 'moof') tranches.push({ vue: contenu, position: p });
      else moov ??= contenu;
    }
    p += taille;
  }
  if (!moov) throw new Error('Sommaire de la vidéo introuvable.');
  return { moov, tranches };
}

/**
 * Échantillons d'une piste rangés dans les petits sommaires (voir lireEchantillons). Chaque information est
 * écrite pour l'échantillon, sinon pour la tranche (tfhd), sinon pour toute la piste (« habituels », trex).
 */
function lireTranches(tranches, numero, habituels, echelle, decalage) {
  const liste = [];
  let instant = 0;
  for (const { vue, position } of tranches) {
    const [moof] = boites(vue, 0, vue.byteLength);
    let suite = position;   // sans position écrite : à la suite de ce qui précède
    for (const traf of boites(vue, moof.debut, moof.fin).filter((b) => b.nom === 'traf')) {
      const entete = trouver(vue, traf, 'tfhd');
      let p = entete.debut + 8;
      const options = vue.getUint32(entete.debut) & 0xffffff;
      const base = options & 1 ? Number(vue.getBigUint64(p)) : position;
      if (options & 1) p += 8;
      if (options & 2) p += 4;
      const lire = (drapeau, habituel) => {
        if (!(options & drapeau)) return habituel;
        p += 4;
        return vue.getUint32(p - 4);
      };
      const duree = lire(0x8, habituels.duree);
      const taille = lire(0x10, habituels.taille);
      const drapeaux = lire(0x20, habituels.drapeaux);
      const laPiste = vue.getUint32(entete.debut + 4) === numero;
      const horloge = trouver(vue, traf, 'tfdt');
      if (laPiste && horloge) instant = vue.getUint8(horloge.debut) === 1 ? Number(vue.getBigUint64(horloge.debut + 4)) : vue.getUint32(horloge.debut + 4);

      for (const trun of boites(vue, traf.debut, traf.fin).filter((b) => b.nom === 'trun')) {
        const choix = vue.getUint32(trun.debut) & 0xffffff;
        let q = trun.debut + 8;
        const suivant = () => { q += 4; return q - 4; };
        if (choix & 0x1) suite = base + vue.getInt32(suivant());
        const premiers = choix & 0x4 ? vue.getUint32(suivant()) : null;
        for (let i = 0; i < vue.getUint32(trun.debut + 4); i += 1) {
          const d = choix & 0x100 ? vue.getUint32(suivant()) : duree;
          const t = choix & 0x200 ? vue.getUint32(suivant()) : taille;
          const propres = choix & 0x400 ? vue.getUint32(suivant()) : drapeaux;
          const ecart = choix & 0x800 ? vue.getInt32(suivant()) : 0;
          if (laPiste) {
            liste.push({
              position: suite,
              taille: t,
              temps: (instant + ecart) / echelle + decalage,
              duree: d / echelle,
              cle: !((i === 0 && premiers !== null ? premiers : propres) & 0x10000),   // « dépend d'une autre image »
            });
            instant += d;
          }
          suite += t;
        }
      }
    }
  }
  return liste;
}

/** Nom du décodeur H.264 ou HEVC, d'après ses réglages rangés dans le fichier. */
function nomDuDecodeur(nom, reglages) {
  const hexa = (octet) => octet.toString(16).padStart(2, '0');
  if (nom === 'avcC') return `avc1.${hexa(reglages[1])}${hexa(reglages[2])}${hexa(reglages[3])}`;
  let compatibles = 0;   // ces 32 bits s'écrivent à l'envers
  for (let i = 0; i < 32; i += 1) if ((reglages[2 + (i >> 3)] >> (7 - (i % 8))) & 1) compatibles += 2 ** i;
  const contraintes = [...reglages.slice(6, 12)];
  while (contraintes.length > 0 && contraintes.at(-1) === 0) contraintes.pop();
  return [
    'hvc1',
    `${['', 'A', 'B', 'C'][reglages[1] >> 6]}${reglages[1] & 31}`,
    compatibles.toString(16).toUpperCase(),
    `${reglages[1] & 32 ? 'H' : 'L'}${reglages[12]}`,
    ...contraintes.map((octet) => octet.toString(16).toUpperCase()),
  ].join('.');
}

/**
 * Montage (« elst »), en secondes : { attente, depart, decalage, fin }. La piste commence après « attente »,
 * à partir de son instant « depart » ; « decalage » passe des instants de la piste à ceux de la vidéo.
 */
function lireMontage(vue, piste, echelle, echelleFilm) {
  const b = trouver(vue, piste, 'edts', 'elst');
  if (!b) return { attente: 0, depart: 0, decalage: 0, fin: Infinity };
  const long = vue.getUint8(b.debut) === 1;
  let attente = 0;
  const parties = [];
  for (let i = 0; i < vue.getUint32(b.debut + 4); i += 1) {
    const p = b.debut + 8 + i * (long ? 20 : 12);
    const duree = (long ? Number(vue.getBigUint64(p)) : vue.getUint32(p)) / echelleFilm;
    const depart = long ? Number(vue.getBigInt64(p + 8)) : vue.getInt32(p + 4);
    if (depart < 0) attente += duree;
    else parties.push({ duree, depart: depart / echelle });
  }
  if (parties.length > 1) throw new Error('Vidéo montée en plusieurs morceaux.');
  const { duree = 0, depart = 0 } = parties[0] ?? {};
  return { attente, depart, decalage: attente - depart, fin: duree > 0 ? attente + duree : Infinity };
}

/** Chaque image (ou petit bout de son) d'une piste : { position, taille, temps, duree, cle }. */
function lireEchantillons(vue, table, echelle, decalage) {
  const lire = (nom) => trouver(vue, table, nom);
  const u32 = (p) => vue.getUint32(p);
  const tailles = lire('stsz');
  const commune = u32(tailles.debut + 4);
  const nombre = u32(tailles.debut + 8);
  const liste = Array.from({ length: nombre }, (_, i) => ({
    position: 0, taille: commune || u32(tailles.debut + 12 + 4 * i), temps: 0, duree: 0, cle: true,
  }));

  // Positions dans le fichier : les échantillons sont rangés par paquets
  const longues = lire('co64');
  const paquets = longues ?? lire('stco');
  const regles = lire('stsc');
  const nbRegles = u32(regles.debut + 4);
  let n = 0;
  let regle = 0;
  for (let k = 0; k < u32(paquets.debut + 4); k += 1) {
    while (regle + 1 < nbRegles && u32(regles.debut + 8 + 12 * (regle + 1)) <= k + 1) regle += 1;
    let position = longues ? Number(vue.getBigUint64(paquets.debut + 8 + 8 * k)) : u32(paquets.debut + 8 + 4 * k);
    for (let i = u32(regles.debut + 8 + 12 * regle + 4); i > 0 && n < nombre; i -= 1, n += 1) {
      liste[n].position = position;
      position += liste[n].taille;
    }
  }

  // Instants : durées bout à bout, puis écart entre l'ordre de décodage et l'ordre d'affichage
  const derouler = (b, action) => {
    let i = 0;
    for (let k = 0; b && k < u32(b.debut + 4); k += 1) {
      for (let j = u32(b.debut + 8 + 8 * k); j > 0 && i < nombre; j -= 1, i += 1) action(liste[i], b.debut + 12 + 8 * k);
    }
  };
  let instant = 0;
  derouler(lire('stts'), (e, p) => {
    e.temps = instant / echelle + decalage;
    e.duree = u32(p) / echelle;
    instant += u32(p);
  });
  derouler(lire('ctts'), (e, p) => { e.temps += vue.getInt32(p) / echelle; });

  // Images complètes, par lesquelles le décodage peut commencer (sans liste : toutes)
  const cles = lire('stss');
  if (cles) {
    liste.forEach((e) => { e.cle = false; });
    for (let k = 0; k < u32(cles.debut + 4); k += 1) liste[u32(cles.debut + 8 + 4 * k) - 1].cle = true;
  }
  return liste;
}

/**
 * Ouvre une vidéo : { video, son, sonore } (sonore : vrai si elle a du son, même d'un format non géré).
 * video : { codec, description, largeur, hauteur, rotation (0, 90, 180 ou 270°), hdr, couleurs, fin, echantillons }.
 * son   : { esds, canaux, frequence, saut, attente, fin, echantillons }, ou null s'il n'y a pas de son AAC.
 */
export async function lireMp4(fichier) {
  const { moov: vue, tranches } = await lireSommaires(fichier);
  const [moov] = boites(vue, 0, vue.byteLength);
  const film = trouver(vue, moov, 'mvhd');
  const echelleFilm = vue.getUint32(film.debut + (vue.getUint8(film.debut) === 1 ? 20 : 12));
  const octets = (b) => new Uint8Array(vue.buffer.slice(b.debut, b.fin));
  let video = null;
  let son = null;
  let sonore = false;

  for (const piste of boites(vue, moov.debut, moov.fin).filter((b) => b.nom === 'trak')) {
    const genre = nomDe(vue, trouver(vue, piste, 'mdia', 'hdlr').debut + 8);
    const description = trouver(vue, piste, 'mdia', 'minf', 'stbl', 'stsd');
    if (!description || (genre !== 'vide' && genre !== 'soun')) continue;
    const [entree] = boites(vue, description.debut + 8, description.fin);
    const table = trouver(vue, piste, 'mdia', 'minf', 'stbl');
    const horloge = trouver(vue, piste, 'mdia', 'mdhd');
    const echelle = vue.getUint32(horloge.debut + (vue.getUint8(horloge.debut) === 1 ? 20 : 12));
    const entete = trouver(vue, piste, 'tkhd');
    const echantillons = (decalage) => {
      const liste = lireEchantillons(vue, table, echelle, decalage);
      if (liste.length > 0 || tranches.length === 0) return liste;
      const numero = vue.getUint32(entete.debut + (vue.getUint8(entete.debut) === 1 ? 20 : 12));
      const extension = trouver(vue, moov, 'mvex');
      const trex = extension && boites(vue, extension.debut, extension.fin)
        .find((b) => b.nom === 'trex' && vue.getUint32(b.debut + 4) === numero);
      const [duree, taille, drapeaux] = [12, 16, 20].map((p) => (trex ? vue.getUint32(trex.debut + p) : 0));
      return lireTranches(tranches, numero, { duree, taille, drapeaux }, echelle, decalage);
    };

    if (genre === 'soun') sonore = true;
    if (genre === 'vide' && !video && entree) {
      const details = boites(vue, entree.debut + 78, entree.fin);
      const reglages = details.find((b) => b.nom === 'avcC' || b.nom === 'hvcC');
      const couleurs = details.find((b) => b.nom === 'colr' && nomDe(vue, b.debut).startsWith('ncl'));
      if (!reglages) continue;
      const montage = lireMontage(vue, piste, echelle, echelleFilm);
      const matrice = entete.debut + (vue.getUint8(entete.debut) === 1 ? 52 : 40);
      const angle = (Math.atan2(vue.getInt32(matrice + 4), vue.getInt32(matrice)) * 180) / Math.PI;
      video = {
        codec: nomDuDecodeur(reglages.nom, octets(reglages)),
        description: octets(reglages),
        largeur: vue.getUint16(entree.debut + 24),
        hauteur: vue.getUint16(entree.debut + 26),
        rotation: (Math.round(angle / 90) * 90 + 360) % 360,
        hdr: couleurs ? [16, 18].includes(vue.getUint16(couleurs.debut + 6)) : false,   // PQ ou HLG
        couleurs: couleurs ? octets(couleurs) : null,
        fin: montage.fin,
        echantillons: echantillons(montage.decalage),
      };
    } else if (genre === 'soun' && !son && entree?.nom === 'mp4a') {
      // Dans un MOV, les réglages du son (esds) sont rangés plus profond que dans un MP4 : on les cherche
      let p = entree.debut;
      while (p < entree.fin - 8 && nomDe(vue, p + 4) !== 'esds') p += 1;
      if (p >= entree.fin - 8) continue;
      const montage = lireMontage(vue, piste, echelle, echelleFilm);
      son = {
        esds: new Uint8Array(vue.buffer.slice(p + 8, p + vue.getUint32(p))),
        canaux: vue.getUint16(entree.debut + 16),
        frequence: echelle,
        saut: Math.round(montage.depart * echelle),
        attente: montage.attente,
        fin: montage.fin,
        echantillons: echantillons(montage.decalage),
      };
    }
  }
  if (!video || video.echantillons.length === 0) throw new Error('Images de la vidéo introuvables.');
  return { video, son, sonore };
}

/** Renvoie une fonction qui lit un échantillon ; le fichier est lu par morceaux de 4 Mo, jamais en entier. */
export function lecteurDOctets(fichier) {
  const MORCEAU = 4 * 1024 * 1024;
  let debut = 0;
  let octets = new Uint8Array(0);
  return async ({ position, taille }) => {
    if (position < debut || position + taille > debut + octets.length) {
      debut = position;
      octets = new Uint8Array(await fichier.slice(position, position + Math.max(MORCEAU, taille)).arrayBuffer());
    }
    return octets.slice(position - debut, position - debut + taille);
  };
}

/* ==========================================================================
   2. Écrire
   ========================================================================== */

const ECHELLE = 90000;   // les instants s'écrivent en 90 000es de seconde (habituel pour la vidéo)

const u16 = (n) => [(n >> 8) & 255, n & 255];
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const lettres = (texte) => [...texte].map((c) => c.charCodeAt(0));
const zeros = (n) => new Array(n).fill(0);
/** Comment poser l'image (l × h) à l'écran : tournée de 0, 90, 180 ou 270°, puis ramenée dans le cadre. */
function matrice(rotation = 0, l = 0, h = 0) {
  const [a, b, x, y] = { 0: [1, 0, 0, 0], 90: [0, 1, h, 0], 180: [-1, 0, l, h], 270: [0, -1, 0, l] }[rotation];
  return [...[a, b, 0, -b, a, 0, x, y].flatMap((n) => u32(n * 65536)), ...u32(0x40000000)];
}

/** Une boîte : sa taille, son nom, puis son contenu (listes d'octets mises bout à bout). */
function boite(nom, ...contenus) {
  const taille = 8 + contenus.reduce((somme, c) => somme + c.length, 0);
  const octets = new Uint8Array(taille);
  octets.set([...u32(taille), ...lettres(nom)]);
  let p = 8;
  for (const contenu of contenus) {
    octets.set(contenu, p);
    p += contenu.length;
  }
  return octets;
}

/** Une table de nombres : combien de lignes, puis les lignes. */
function table(nom, lignes, version = 0) {
  return boite(nom, [version, 0, 0, 0], u32(lignes.length), lignes.flat().flatMap(u32));
}

/** Regroupe les valeurs identiques qui se suivent : [[combien, valeur], …]. */
function regrouper(valeurs) {
  const groupes = [];
  for (const valeur of valeurs) {
    if (groupes.length > 0 && groupes.at(-1)[1] === valeur) groupes.at(-1)[0] += 1;
    else groupes.push([1, valeur]);
  }
  return groupes;
}

/** Une piste du sommaire. */
function ecrirePiste(numero, piste, positions) {
  const estVideo = piste.genre === 'vide';
  const { paquets } = piste;
  const total = piste.durees.reduce((somme, d) => somme + d, 0);
  const duree = Math.round((piste.duree ?? total / piste.echelle) * ECHELLE);   // ce qui est montré
  const parPaquet = regrouper(paquets.map((p) => p.nombre));
  let premier = 1;
  const regles = parPaquet.map(([combien, nombre]) => {
    const ligne = [premier, nombre, 1];
    premier += combien;
    return ligne;
  });
  const cles = piste.cles?.flatMap((cle, i) => (cle ? [[i + 1]] : []));
  const montage = [
    ...(piste.attente > 0 ? [[Math.round(piste.attente * ECHELLE), 0xffffffff, 65536]] : []),
    [duree, piste.saut ?? 0, 65536],
  ];
  return boite('trak',
    boite('tkhd', [0, 0, 0, 3], u32(0), u32(0), u32(numero), u32(0), u32(duree + Math.round((piste.attente ?? 0) * ECHELLE)), zeros(8),
      u16(0), u16(estVideo ? 0 : 1), u16(estVideo ? 0 : 256), u16(0), matrice(piste.rotation, piste.largeur, piste.hauteur),
      u32((piste.largeur ?? 0) * 65536), u32((piste.hauteur ?? 0) * 65536)),
    boite('edts', table('elst', montage)),
    boite('mdia',
      boite('mdhd', zeros(12), u32(piste.echelle), u32(total), u16(0x55c4), u16(0)),
      boite('hdlr', zeros(8), lettres(piste.genre), zeros(12), lettres('FA4IT'), [0]),
      boite('minf',
        estVideo ? boite('vmhd', [0, 0, 0, 1], zeros(8)) : boite('smhd', zeros(8)),
        boite('dinf', boite('dref', zeros(4), u32(1), boite('url ', [0, 0, 0, 1]))),
        boite('stbl',
          boite('stsd', zeros(4), u32(1), piste.entree),
          table('stts', regrouper(piste.durees)),
          ...(piste.ecarts?.some((e) => e !== 0) ? [table('ctts', regrouper(piste.ecarts), 1)] : []),
          ...(cles ? [table('stss', cles)] : []),
          table('stsc', regles),
          boite('stsz', zeros(8), u32(piste.donnees.length), piste.donnees.flatMap((d) => u32(d.length))),
          table('stco', positions.map((p) => [p]))))));
}

/** Range une piste par paquets d'une seconde, pour alterner images et son dans le fichier. */
function mettreEnPaquets(piste) {
  const paquets = [];
  let instant = 0;
  piste.donnees.forEach((donnees, i) => {
    const seconde = Math.floor(instant / piste.echelle);
    if (paquets.at(-1)?.seconde !== seconde) paquets.push({ seconde, debut: i, nombre: 0 });
    paquets.at(-1).nombre += 1;
    instant += piste.durees[i];
  });
  return { ...piste, paquets };
}

/** Les morceaux du nouveau fichier. Avec une vidéo d'origine : les zones à y reprendre, réunies quand elles se suivent. */
function assembler(contenu, origine) {
  if (!origine) return contenu;
  const zones = [];
  for (const { position, length } of contenu) {
    if (zones.at(-1)?.fin === position) zones.at(-1).fin += length;
    else zones.push({ debut: position, fin: position + length });
  }
  return zones.map(({ debut, fin }) => origine.slice(debut, fin));
}

/**
 * Fabrique un fichier MP4 (Blob).
 * video : { largeur, hauteur, description (avcC), images: [{ donnees, temps, cle }], duree } — images dans
 *         l'ordre où l'encodeur les donne, temps et durée en secondes ; facultatif : rotation, couleurs (colr) ;
 * son   : { esds, canaux, frequence, morceaux: [{ donnees, duree }], saut, attente, duree } ou null — « saut » :
 *         début à ne pas jouer ; durées des morceaux et saut en échantillons de son, le reste en secondes ;
 * origine : la vidéo d'où viennent les images et le son, s'ils sont repris tels quels. « donnees » est alors
 *         { position, length } dans ce fichier, et rien n'est chargé en mémoire.
 */
export function ecrireMp4({ video, son = null, origine = null }) {
  const affichage = video.images.map((image) => Math.round(image.temps * ECHELLE));
  const decodage = [...affichage].sort((a, b) => a - b);   // l'encodeur peut donner des images dans le désordre
  const fin = Math.max(decodage.at(-1) + 1, Math.round(video.duree * ECHELLE));
  const pistes = [mettreEnPaquets({
    genre: 'vide',
    echelle: ECHELLE,
    largeur: video.largeur,
    hauteur: video.hauteur,
    rotation: video.rotation,
    donnees: video.images.map((image) => image.donnees),
    durees: decodage.map((t, i) => (decodage[i + 1] ?? fin) - t),
    ecarts: affichage.map((t, i) => t - decodage[i]),
    cles: video.images.map((image) => image.cle),
    entree: boite('avc1', zeros(6), u16(1), zeros(16), u16(video.largeur), u16(video.hauteur),
      u32(72 * 65536), u32(72 * 65536), u32(0), u16(1), zeros(32), u16(24), u16(0xffff), boite('avcC', video.description),
      boite('colr', video.couleurs ?? [...lettres('nclx'), ...u16(1), ...u16(1), ...u16(1), 0])),   // sinon, celles de la vidéo HD (bt709)
  })];
  if (son && son.morceaux.length > 0) {
    pistes.push(mettreEnPaquets({
      genre: 'soun',
      echelle: son.frequence,
      donnees: son.morceaux.map((m) => m.donnees),
      durees: son.morceaux.map((m) => m.duree),
      duree: son.duree,
      saut: son.saut,
      attente: son.attente,
      entree: boite('mp4a', zeros(6), u16(1), zeros(8), u16(son.canaux), u16(16), zeros(4), u32(son.frequence * 65536),
        boite('esds', son.esds)),
    }));
  }

  // Ordre dans le fichier : seconde par seconde, les images puis le son
  const ordre = pistes.flatMap((piste, n) => piste.paquets.map((paquet) => ({ n, ...paquet })))
    .sort((a, b) => a.seconde - b.seconde || a.n - b.n);
  const contenu = ordre.flatMap(({ n, debut, nombre }) => pistes[n].donnees.slice(debut, debut + nombre));
  const poids = contenu.reduce((somme, d) => somme + d.length, 0);
  const identite = boite('ftyp', lettres('mp42'), u32(0), lettres('isommp41mp42'));
  const sommaire = (depart) => {
    const positions = pistes.map(() => []);
    let p = depart;
    for (const { n, debut, nombre } of ordre) {
      positions[n].push(p);
      for (let i = debut; i < debut + nombre; i += 1) p += pistes[n].donnees[i].length;
    }
    const maintenant = Math.floor(Date.now() / 1000) + 2082844800;   // date de création, comptée depuis 1904
    return boite('moov',
      boite('mvhd', zeros(4), u32(maintenant), u32(maintenant), u32(ECHELLE), u32(fin), u32(65536), u16(256), zeros(10), matrice(), zeros(24), u32(pistes.length + 1)),
      ...pistes.map((piste, n) => ecrirePiste(n + 1, piste, positions[n])));
  };
  // Le sommaire est placé avant les images : sa taille ne dépend pas des positions qu'il contient
  const avant = identite.length + sommaire(0).length + 8;
  return new Blob([identite, sommaire(avant), new Uint8Array([...u32(poids + 8), ...lettres('mdat')]), ...assembler(contenu, origine)], { type: 'video/mp4' });
}

/* ==========================================================================
   3. Remettre au propre
   ========================================================================== */

/**
 * La même vidéo, images et son inchangés, dans un fichier MP4 simple. L'iPhone écrit une vidéo filmée dans
 * une page web en tranches : on peut la lire, mais pas toujours l'enregistrer dans Photos.
 */
export async function remettreAuPropre(fichier) {
  const { video, son } = await lireMp4(fichier);
  if (!video.codec.startsWith('avc1')) throw new Error(`Format ${video.codec} non géré.`);
  const endroit = ({ position, taille }) => ({ position, length: taille });
  const debut = Math.min(...video.echantillons.map((e) => e.temps));   // la vidéo commence à sa première image
  const images = video.echantillons.map((e) => ({ donnees: endroit(e), temps: e.temps - debut, cle: e.cle }));
  const fin = Math.max(...video.echantillons.map((e) => e.temps + e.duree)) - debut;

  let piste = null;
  if (son && son.echantillons.length > 0) {
    const morceaux = son.echantillons.map((e) => ({ donnees: endroit(e), duree: Math.round(e.duree * son.frequence) }));
    // Début du son par rapport à celui des images : ce qui est avant n'est pas joué
    const ecart = son.echantillons[0].temps + son.saut / son.frequence - debut;
    const saut = son.saut + Math.round(Math.max(0, -ecart) * son.frequence);
    const total = morceaux.reduce((somme, m) => somme + m.duree, 0);
    piste = {
      esds: son.esds, canaux: son.canaux, frequence: son.frequence, morceaux, saut, attente: Math.max(0, ecart),
      duree: Math.min((total - saut) / son.frequence, fin - Math.max(0, ecart)),
    };
  }
  return ecrireMp4({ video: { ...video, images, duree: fin }, son: piste, origine: fichier });
}
