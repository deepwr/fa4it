// FA 4 IT — js/camera.js
// Filmer une série dans l'app, en bonne qualité (v29).
// « Prendre une vidéo », dans le menu de l'iPhone, enregistre une image petite et très compressée,
// et une page web ne peut pas le régler. Ici, l'app ouvre elle-même la caméra : 1080p, 60 images par
// seconde si l'appareil sait le faire, peu compressé. Le film reste sur l'appareil.
//
//   filmer() → { fichier, cadence } (cadence : images par seconde obtenues), ou null si on ferme.

import { lireReglage, ecrireReglage } from './db.js';
import { lireMp4, remettreAuPropre } from './mp4.js';

// On demande l'image couchée, même téléphone debout : l'iPhone la tourne lui-même. Demandée debout,
// certaines versions d'iOS l'enregistrent de travers.
const IMAGE = {
  facingMode: { ideal: 'environment' },   // la caméra arrière
  width: { ideal: 1920 },
  height: { ideal: 1080 },
  frameRate: { ideal: 60 },
};
const SON = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };   // le son tel quel
const DEBIT = 20_000_000;   // bits par seconde : environ 2,5 Mo par seconde de film
const DUREE_MAX = 120;      // secondes ; au-delà, le film prendrait trop de mémoire

export const peutFilmer = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

/** Le format du film ('' : l'appareil choisit). */
const formatDuFilm = () => ['video/mp4', 'video/webm'].find((f) => MediaRecorder.isTypeSupported(f)) ?? '';

/** Le film prêt à analyser et à enregistrer, avec le nombre d'images par seconde réellement obtenu. */
async function preparer(brut) {
  let film = brut;
  let cadence = null;
  try {
    film = await remettreAuPropre(brut);
    const temps = (await lireMp4(film)).video.echantillons.map((e) => e.temps);
    const duree = Math.max(...temps) - Math.min(...temps);
    if (duree > 0) cadence = Math.round((temps.length - 1) / duree);
  } catch (erreur) {
    console.warn('Film gardé tel que l’appareil l’a écrit :', erreur);
  }
  const date = new Date();
  const nombre = (n) => String(n).padStart(2, '0');
  const nom = `serie-${date.getFullYear()}-${nombre(date.getMonth() + 1)}-${nombre(date.getDate())}-${nombre(date.getHours())}h${nombre(date.getMinutes())}`;
  const type = film.type.split(';')[0] || 'video/mp4';
  return { fichier: new File([film], `${nom}.${type === 'video/webm' ? 'webm' : 'mp4'}`, { type }), cadence };
}

const PROBLEMES = {
  NotAllowedError: 'L’accès à la caméra est refusé. Sur iPhone, autorisez-le dans Réglages, Apps, Safari, Appareil photo, puis rouvrez l’app.',
  NotFoundError: 'Aucune caméra trouvée sur cet appareil.',
  NotReadableError: 'La caméra est déjà utilisée par une autre app. Fermez-la, puis réessayez.',
};

/** Ouvre la caméra en plein écran. */
export async function filmer() {
  const avecSon = await lireReglage('filmSon', false) === true;
  return new Promise((resoudre) => {
    const boite = document.createElement('dialog');
    boite.className = 'camera';
    boite.tabIndex = -1;
    boite.setAttribute('aria-label', 'Filmer la série');
    boite.innerHTML = `
      <video class="camera-image" autoplay muted playsinline></video>
      <div class="camera-haut">
        <p class="camera-etat" role="status"></p>
        <button class="camera-fermer" type="button" aria-label="Fermer la caméra">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="camera-bas">
        <label class="camera-son"><input type="checkbox" role="switch" class="interrupteur"${avecSon ? ' checked' : ''}> Son</label>
        <button class="camera-bouton" type="button" aria-label="Commencer à filmer" disabled></button>
        <span class="camera-temps" role="timer">0:00</span>
      </div>`;
    document.body.append(boite);
    const [image, etat, fermer, son, bouton, chrono] = ['.camera-image', '.camera-etat', '.camera-fermer', '.camera-son input', '.camera-bouton', '.camera-temps']
      .map((nom) => boite.querySelector(nom));

    let flux = null;           // ce que voit la caméra
    let enregistreur = null;   // non nul pendant qu'on filme
    let verrou = null;         // garde l'écran allumé
    let minuteur = null;
    let ouverture = 0;         // change à chaque ouverture : une réponse en retard est ignorée
    let resultat = null;
    let fermee = false;

    const eteindre = () => {
      flux?.getTracks().forEach((piste) => piste.stop());
      flux = null;
      image.srcObject = null;
    };

    const ouvrir = async () => {
      eteindre();
      ouverture += 1;
      const numero = ouverture;
      bouton.disabled = true;
      etat.textContent = 'Ouverture de la caméra…';
      try {
        const nouveau = await navigator.mediaDevices.getUserMedia({ video: IMAGE, audio: son.checked ? SON : false });
        if (fermee || numero !== ouverture) {
          nouveau.getTracks().forEach((piste) => piste.stop());
          return;
        }
        flux = nouveau;
        const [piste] = flux.getVideoTracks();
        // Caméra reprise par l'iPhone (appel, autre app) : on garde ce qui est déjà filmé
        piste.addEventListener('ended', () => { if (flux === nouveau) arreter(); });
        image.srcObject = flux;
        await image.play().catch(() => {});   // l'image s'affichera toute seule (autoplay)
        const { width = 0, height = 0, frameRate } = piste.getSettings();
        const taille = Math.min(width, height);
        etat.textContent = `${taille ? `${taille}p` : 'Caméra prête'}${frameRate ? `, ${Math.round(frameRate)} images/s` : ''}. Téléphone fixe, disque entier visible.`;
        bouton.disabled = false;
      } catch (erreur) {
        if (fermee || numero !== ouverture) return;
        if (son.checked && erreur.name === 'NotAllowedError') {   // peut-être seulement le micro : on essaie sans
          son.checked = false;
          await ouvrir();
          return;
        }
        console.warn('Caméra :', erreur);
        etat.textContent = PROBLEMES[erreur.name] ?? 'La caméra ne s’est pas ouverte. Fermez, puis réessayez.';
      }
    };

    const demarrer = () => {
      const morceaux = [];
      const format = formatDuFilm();
      try {
        enregistreur = new MediaRecorder(flux, { ...(format && { mimeType: format }), videoBitsPerSecond: DEBIT });
        enregistreur.addEventListener('dataavailable', ({ data }) => { if (data.size > 0) morceaux.push(data); });
        enregistreur.addEventListener('stop', () => finir(new Blob(morceaux, { type: enregistreur?.mimeType || format })), { once: true });
        enregistreur.start();
      } catch (erreur) {
        console.warn('Enregistrement :', erreur);
        enregistreur = null;
        etat.textContent = 'L’enregistrement n’a pas démarré. Fermez, puis réessayez.';
        return;
      }
      boite.classList.add('camera-filme');
      bouton.setAttribute('aria-label', 'Arrêter de filmer');
      etat.textContent = 'Film en cours…';
      son.disabled = true;
      const debut = performance.now();
      minuteur = setInterval(() => {
        const secondes = Math.floor((performance.now() - debut) / 1000);
        chrono.textContent = `${Math.floor(secondes / 60)}:${String(secondes % 60).padStart(2, '0')}`;
        if (secondes >= DUREE_MAX) arreter();
      }, 250);
    };

    const arreter = () => {
      clearInterval(minuteur);
      if (enregistreur?.state !== 'inactive') enregistreur?.stop();   // la suite est dans finir()
    };

    const finir = async (brut) => {
      clearInterval(minuteur);
      enregistreur = null;
      if (fermee) return;
      eteindre();
      bouton.disabled = true;
      boite.classList.remove('camera-filme');
      if (brut.size > 0) {
        etat.textContent = 'Préparation du film…';
        resultat = await preparer(brut);
        boite.close();
        return;
      }
      bouton.setAttribute('aria-label', 'Commencer à filmer');
      chrono.textContent = '0:00';
      son.disabled = false;
      await ouvrir();
      etat.textContent = 'Le film est vide : recommencez.';
    };

    const quitter = () => boite.close();
    const surveiller = () => {
      if (document.hidden) arreter();   // iPhone verrouillé ou autre app : la caméra se coupe
      else if (!enregistreur && flux?.getVideoTracks()[0]?.readyState === 'ended') ouvrir();
    };

    bouton.addEventListener('click', () => (enregistreur ? arreter() : demarrer()));
    fermer.addEventListener('click', quitter);
    son.addEventListener('change', () => {
      ecrireReglage('filmSon', son.checked).catch((erreur) => console.warn('Réglage du son :', erreur));
      ouvrir();
    });
    boite.addEventListener('cancel', (evenement) => {   // touche Échap : pendant un film, elle l'arrête sans le perdre
      if (!enregistreur) return;
      evenement.preventDefault();
      arreter();
    });
    window.addEventListener('hashchange', quitter);
    document.addEventListener('visibilitychange', surveiller);
    boite.addEventListener('close', () => {
      fermee = true;
      window.removeEventListener('hashchange', quitter);
      document.removeEventListener('visibilitychange', surveiller);
      arreter();
      eteindre();
      verrou?.release().catch(() => {});
      boite.remove();
      resoudre(resultat);
    }, { once: true });

    boite.showModal();
    boite.focus();   // sinon le contour bleu du clavier s'affiche sur la croix
    navigator.wakeLock?.request('screen').then((obtenu) => {
      if (fermee) obtenu.release().catch(() => {});
      else verrou = obtenu;
    }).catch(() => {});   // refusé (batterie faible) : sans conséquence pour le film
    ouvrir();
  });
}
