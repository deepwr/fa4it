// FA 4 IT — js/accueil.js
// L'écran d'accueil (#/accueil) : le verset du jour et les tuiles des pages.
//
// Le verset du jour :
//   - il est tiré au hasard à l'ouverture de l'app, puis gardé EN MÉMOIRE (variable ci-dessous) :
//     tant que l'app reste ouverte, même en arrière-plan, c'est le même ;
//   - quand l'app est fermée (balayée vers le haut) puis rouverte, la page est rechargée :
//     la mémoire repart de zéro, donc un nouveau verset ;
//   - aucun ne revient avant que tous aient été vus : la liste des versets « à venir »
//     est gardée dans le stockage local de l'iPhone (localStorage).
// Versets : Louis Segond 1910 (LSG), texte exact ; « … » = verset cité en partie.

import { lireBlocs, lirePas, lireReglage, lireSeancesLibres } from './db.js';
import { BLANC, echapper, formaterDateCourte, formaterNombre, jauge, pluriel, sansCoupure } from './ui.js';
import { MOUVEMENTS, compter } from './modele.js';
import { avancement, resumePrescription } from './seance.js';
import { avancementSeances } from './programmation.js';
import { texteActivite } from './activite.js';
import { ORDRE_MOUVEMENTS, pointsDuMouvement, texteEcart } from './suivi.js';
import { htmlBarreChargee, lireReglagesBarre, prochaineCharge } from './disques.js';
import { indexDesExercices, reperesExercice } from './reperes.js';

/* ==========================================================================
   1. Les versets
   ========================================================================== */

export const VERSETS = [
  { texte: "Je puis tout par celui qui me fortifie.", reference: "Philippiens 4, 13" },
  { texte: "…oubliant ce qui est en arrière et me portant vers ce qui est en avant, je cours vers le but…", reference: "Philippiens 3, 13-14" },
  { texte: "Ne savez-vous pas que ceux qui courent dans le stade courent tous, mais qu’un seul remporte le prix ? Courez de manière à le remporter.", reference: "1 Corinthiens 9, 24" },
  { texte: "Tous ceux qui combattent s’imposent toute espèce d’abstinences, et ils le font pour obtenir une couronne corruptible ; mais nous, faisons-le pour une couronne incorruptible.", reference: "1 Corinthiens 9, 25" },
  { texte: "Moi donc, je cours, non pas comme à l’aventure ; je frappe, non pas comme battant l’air.", reference: "1 Corinthiens 9, 26" },
  { texte: "J’ai combattu le bon combat, j’ai achevé la course, j’ai gardé la foi.", reference: "2 Timothée 4, 7" },
  { texte: "Car ce n’est pas un esprit de timidité que Dieu nous a donné, mais un esprit de force, d’amour et de sagesse.", reference: "2 Timothée 1, 7" },
  { texte: "…courons avec persévérance dans la carrière qui nous est ouverte…", reference: "Hébreux 12, 1" },
  { texte: "Il est vrai que tout châtiment semble d’abord un sujet de tristesse, et non de joie ; mais il produit plus tard pour ceux qui ont été ainsi exercés un fruit paisible de justice.", reference: "Hébreux 12, 11" },
  { texte: "Fortifiez donc vos mains languissantes Et vos genoux affaiblis…", reference: "Hébreux 12, 12" },
  { texte: "Il donne de la force à celui qui est fatigué, Et il augmente la vigueur de celui qui tombe en défaillance.", reference: "Ésaïe 40, 29" },
  { texte: "Mais ceux qui se confient en l’Éternel renouvellent leur force. Ils prennent le vol comme les aigles ; Ils courent, et ne se lassent point, Ils marchent, et ne se fatiguent point.", reference: "Ésaïe 40, 31" },
  { texte: "Ne t’ai-je pas donné cet ordre : Fortifie-toi et prends courage ? Ne t’effraie point et ne t’épouvante point, car l’Éternel, ton Dieu, est avec toi dans tout ce que tu entreprendras.", reference: "Josué 1, 9" },
  { texte: "…nous nous glorifions même des afflictions, sachant que l’affliction produit la persévérance, la persévérance la victoire dans l’épreuve, et cette victoire l’espérance.", reference: "Romains 5, 3-4" },
  { texte: "Mes frères, regardez comme un sujet de joie complète les diverses épreuves auxquelles vous pouvez être exposés, sachant que l’épreuve de votre foi produit la patience.", reference: "Jacques 1, 2-3" },
  { texte: "Ne nous lassons pas de faire le bien ; car nous moissonnerons au temps convenable, si nous ne nous relâchons pas.", reference: "Galates 6, 9" },
  { texte: "Car sept fois le juste tombe, et il se relève…", reference: "Proverbes 24, 16" },
  { texte: "Celui qui est lent à la colère vaut mieux qu’un héros, Et celui qui est maître de lui-même, que celui qui prend des villes.", reference: "Proverbes 16, 32" },
  { texte: "Tout ce que vous faites, faites-le de bon cœur, comme pour le Seigneur et non pour des hommes…", reference: "Colossiens 3, 23" },
  { texte: "…Ma grâce te suffit, car ma puissance s’accomplit dans la faiblesse.", reference: "2 Corinthiens 12, 9" },
  { texte: "Nous sommes pressés de toute manière, mais non réduits à l’extrémité ; dans la détresse, mais non dans le désespoir ; persécutés, mais non abandonnés ; abattus, mais non perdus…", reference: "2 Corinthiens 4, 8-9" },
  { texte: "C’est Dieu qui me ceint de force, Et qui me conduit dans la voie droite.", reference: "Psaume 18, 33" },
  { texte: "Il exerce mes mains au combat, Et mes bras tendent l’arc d’airain.", reference: "Psaume 18, 35" },
  { texte: "…si je suis tombée, je me relèverai ; Si je suis assise dans les ténèbres, L’Éternel sera ma lumière.", reference: "Michée 7, 8" },
  { texte: "Et tu me donnes la force du buffle ; Je suis arrosé avec une huile fraîche.", reference: "Psaume 92, 11" }
];

const CLE_A_VENIR = 'fa4it-versets-a-venir';   // références pas encore vues dans ce tour
const CLE_DERNIER = 'fa4it-dernier-verset';    // dernier verset montré (pour ne pas le revoir aussitôt)

let versetChoisi = null;   // le verset de cette ouverture de l'app

function lireStockage(cle) {
  try {
    return window.localStorage.getItem(cle);
  } catch {
    return null;   // stockage indisponible : on tire simplement au hasard
  }
}

function ecrireStockage(cle, valeur) {
  try {
    window.localStorage.setItem(cle, valeur);
  } catch {
    // tant pis : le verset change quand même à chaque ouverture
  }
}

/** Mélange de Fisher-Yates : chaque ordre a la même chance. */
function melanger(liste) {
  const copie = [...liste];
  for (let i = copie.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copie[i], copie[j]] = [copie[j], copie[i]];
  }
  return copie;
}

/** Le verset de cette ouverture de l'app (tiré une seule fois). */
export function versetDuJour() {
  if (versetChoisi) return versetChoisi;
  const references = VERSETS.map((v) => v.reference);
  let aVenir = [];
  try {
    aVenir = JSON.parse(lireStockage(CLE_A_VENIR) ?? '[]').filter((r) => references.includes(r));
  } catch {
    aVenir = [];
  }
  if (aVenir.length === 0) {
    // Nouveau tour : tous les versets, dans un ordre au hasard, sans recommencer par le dernier vu
    const dernier = lireStockage(CLE_DERNIER);
    aVenir = melanger(references);
    if (aVenir.length > 1 && aVenir[0] === dernier) aVenir.push(aVenir.shift());
  }
  const reference = aVenir.shift();
  ecrireStockage(CLE_A_VENIR, JSON.stringify(aVenir));
  ecrireStockage(CLE_DERNIER, reference);
  versetChoisi = VERSETS.find((v) => v.reference === reference);
  return versetChoisi;
}

/* ==========================================================================
   2. Ce que montrent les tuiles : la prochaine séance, les derniers e1RM,
      et une petite ligne sous les autres titres
   ========================================================================== */

async function informations() {
  const [blocs, libres, pas] = await Promise.all([lireBlocs(), lireSeancesLibres(), lirePas()]);
  // Nombre de séances faites, tous blocs confondus, séances libres comprises (v23)
  const faites = libres.length
    + blocs.reduce((n, b) => n + b.semaines.reduce((m, s) => m + s.jours.filter((j) => j.dateRealisee).length, 0), 0);
  const communes = {
    activite: texteActivite(libres, pas),
    historique: faites > 0 ? pluriel(faites, 'séance faite', 'séances faites') : 'Aucune séance',
    sauvegarde: await texteSauvegarde(blocs, libres),
  };
  if (blocs.length === 0) return { ...communes, seance: { vide: 'Aucun programme' }, suivi: [], programme: 'Aucun bloc' };
  // Même bloc et même « prochaine séance » que l'écran Séance
  const idChoisi = await lireReglage('blocSeance');
  const bloc = blocs.find((b) => b.id === idChoisi) ?? blocs[0];
  let prochaine = null;
  for (const semaine of bloc.semaines) {
    const jour = semaine.jours.find((j) => !j.dateRealisee);
    if (jour) { prochaine = { semaine, jour }; break; }
  }
  return {
    ...communes,
    seance: prochaine ? { ...prochaine, bloc, barre: await barreDeLaSeance(blocs, prochaine.jour) } : { vide: 'Tout est fait' },
    suivi: derniersE1rm(blocs),
    programme: bloc.nom,
  };
}

/** La barre chargée pour la prochaine série de Squat, Bench ou Deadlift (v24). Vide si aucune charge n'est connue. */
async function barreDeLaSeance(blocs, jour) {
  const exercice = jour.exercices.find((e) => e.mouvement !== 'autre' && (e.series.length === 0 || e.series.some((serie) => !serie.faite)));
  if (!exercice) return '';
  const { estimation } = reperesExercice(indexDesExercices(blocs), jour, exercice);
  const suivante = prochaineCharge(exercice, estimation, { paliers: false });
  return suivante ? htmlBarreChargee(suivante, exercice.nom, await lireReglagesBarre()) : '';
}

/** Pour chaque mouvement : l'e1RM projeté de chaque bloc, du plus ancien au plus récent (comme dans Suivi). */
function derniersE1rm(blocs) {
  return ORDRE_MOUVEMENTS
    .map((mouvement) => ({
      nom: MOUVEMENTS[mouvement],
      valeurs: pointsDuMouvement(blocs, mouvement).map((p) => p.e1rm).filter((v) => v !== null),
    }))
    .filter(({ valeurs }) => valeurs.length > 0);
}

/** « Aujourd’hui », « Hier », « Il y a 3 jours », « Jamais ». retard : vrai après 7 jours s'il y a des séries faites ou des séances libres. */
async function texteSauvegarde(blocs, libres) {
  const derniere = await lireReglage('derniereSauvegarde');
  if (!derniere) return { texte: 'Jamais', retard: compter(blocs).seriesFaites + libres.length > 0 };
  const jours = Math.floor((Date.now() - new Date(derniere).getTime()) / 86400000);
  if (jours <= 0) return { texte: 'Aujourd’hui' };
  if (jours === 1) return { texte: 'Hier' };
  return { texte: `Il y a ${pluriel(jours, 'jour')}`, retard: jours > 7 };
}

/* ==========================================================================
   3. L'écran
   ========================================================================== */

// Icônes (traits, couleur donnée par le CSS)
const ICONES = {
  seance: '<path d="M2 12h20M5 8v8M8 6v12M16 6v12M19 8v8"/>',
  programme: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  suivi: '<path d="M3 20h18"/><path d="M4 16l5-6 4 3 7-8"/>',
  activite: '<path d="M2 12.5h4l3-8 5 15 3-7h5"/>',
  historique: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sauvegarde: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  accueil: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
};

export function icone(nom, taille = 28) {
  return `<svg class="icone" width="${taille}" height="${taille}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES[nom]}</svg>`;
}

function tuile(page, titre, detail, { retard = false } = {}) {
  return `
    <a class="tuile" href="#/${page}">
      ${icone(page)}
      <span class="tuile-texte">
        <span class="tuile-titre">${titre}</span>
        <span class="tuile-detail${retard ? ' en-retard' : ''}">${echapper(detail)}</span>
      </span>
    </a>
  `;
}

/** L'aplat bleu : la prochaine séance, sa barre chargée (v24), ses exercices et l'avancement du bloc. */
function tuileSeance(infos) {
  const { semaine, jour, bloc, barre, vide } = infos;
  const entete = (titre, details) => `
    <span class="tuile-texte">
      <span class="tuile-titre">${echapper(titre)}</span>
      <span class="tuile-detail">${details.join(BLANC)}</span>
    </span>`;
  if (vide) return `<a class="tuile tuile-seance" href="#/seance">${entete('Séance', [vide])}</a>`;

  const { faites, total } = avancement(jour);
  const quand = [faites > 0 ? 'Séance en cours' : 'Prochaine séance', `Semaine\u00a0${formaterNombre(semaine.numero) || '?'}`];
  if (faites > 0) quand.push(`${faites}/${total}\u00a0séries faites`);
  else if (jour.datePrevue) quand.push(formaterDateCourte(jour.datePrevue));
  const exercices = jour.exercices.slice(0, 5).map((exercice) => `
    <span><span class="apercu-nom">${echapper(exercice.nom)}</span><span class="apercu-prescription">${resumePrescription({ ...exercice.prescription, chargeMax: null })}</span></span>`).join('');
  const reste = jour.exercices.length - 5;
  const dansLeBloc = avancementSeances(bloc.semaines);
  return `
    <a class="tuile tuile-seance" href="#/seance">
      ${entete(jour.nom, quand)}
      ${barre}
      ${exercices ? `<span class="apercu-seance">${exercices}${reste > 0 ? `<span>et ${pluriel(reste, 'autre')}</span>` : ''}</span>` : ''}
      <span class="tuile-avancement">
        ${jauge(dansLeBloc.faites, dansLeBloc.total)}
        <span>${dansLeBloc.faites}/${dansLeBloc.total} séances du bloc</span>
      </span>
    </a>`;
}

/** Petite courbe des e1RM, bloc après bloc (décorative : les nombres sont écrits à côté). */
function miniCourbe(valeurs) {
  if (valeurs.length < 2) return '';
  const [L, H, marge] = [100, 30, 5];
  const bas = Math.min(...valeurs);
  const etendue = Math.max(...valeurs) - bas || 1;
  const points = valeurs.map((v, i) => [
    Math.round(marge + (i / (valeurs.length - 1)) * (L - 2 * marge)),
    Math.round(H - marge - ((v - bas) / etendue) * (H - 2 * marge)),
  ]);
  const [xFin, yFin] = points.at(-1);
  return `<svg class="mini-courbe" viewBox="0 0 ${L} ${H}" preserveAspectRatio="xMinYMid meet" aria-hidden="true"><polyline points="${points.map((p) => p.join(',')).join(' ')}"/><circle cx="${xFin}" cy="${yFin}" r="4.5"/></svg>`;
}

/** La tuile Suivi : le dernier e1RM de chaque mouvement, l'écart avec le bloc d'avant, la courbe (v22). */
function tuileSuivi(mouvements) {
  if (mouvements.length === 0) return tuile('suivi', 'Suivi', 'e1RM et vitesse');
  const colonnes = mouvements.map(({ nom, valeurs }) => {
    const ecart = valeurs.length > 1 ? valeurs.at(-1) - valeurs.at(-2) : null;
    return `
      <span class="apercu-mouvement">
        <span class="etiquette-chiffre">${nom}</span>
        <span class="apercu-valeur">${valeurs.at(-1).toFixed(1).replace('.', ',')}<small> kg</small></span>
        ${ecart === null ? '' : `<span class="apercu-ecart">${texteEcart(ecart)}</span>`}
        ${miniCourbe(valeurs)}
      </span>`;
  }).join('');
  return `
    <a class="tuile tuile-suivi" href="#/suivi">
      <span class="tuile-entete">
        <span class="tuile-texte">
          <span class="tuile-titre">Suivi</span>
          <span class="tuile-detail">e1RM, écart avec le bloc précédent</span>
        </span>
        ${icone('suivi', 26)}
      </span>
      <span class="apercu-suivi">${colonnes}</span>
    </a>`;
}

async function ecranAccueil() {
  const verset = versetDuJour();
  const infos = await informations();
  return {
    titre: 'Accueil',
    html: `
      <figure class="verset">
        <blockquote class="verset-texte">${echapper(sansCoupure(verset.texte))}</blockquote>
        <figcaption class="texte-secondaire">${echapper(verset.reference)}</figcaption>
      </figure>
      <nav class="tuiles" aria-label="Pages de l’app">
        ${tuileSeance(infos.seance)}
        ${tuileSuivi(infos.suivi)}
        ${tuile('activite', 'Activité', infos.activite)}
        ${tuile('programme', 'Programme', infos.programme)}
        ${tuile('historique', 'Historique', infos.historique)}
        ${tuile('sauvegarde', 'Sauvegarde', infos.sauvegarde.texte, infos.sauvegarde)}
      </nav>
    `,
  };
}

export const ecransAccueil = {
  accueil: { onglet: 'accueil', afficher: ecranAccueil },
};
