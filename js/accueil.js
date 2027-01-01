// FA 4 IT — js/accueil.js
// L'écran d'accueil (#/accueil) : le verset du jour, la prochaine séance avec sa charge et ses
// disques, les semaines du bloc et leurs trois lampes, le suivi, et les autres pages.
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
import { BLANC, echapper, formaterDateCourte, formaterNombre, htmlNom, pluriel, sansCoupure } from './ui.js';
import { MOUVEMENTS, avancement, compter, etatSeance, seancesAFaire } from './modele.js';
import { resumePrescription } from './seance.js';
import { avancementSeances } from './programmation.js';
import { texteActivite } from './activite.js';
import { ORDRE_MOUVEMENTS, pointsDuMouvement, texteEcart } from './suivi.js';
import { lireReglagesBarre, montage, prochaineCharge } from './disques.js';
import { indexDesExercices, reperesExercice } from './reperes.js';
import { LOGO, grandDisque, icone } from './dessins.js';
import { htmlSemaines } from './lampes.js';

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
   2. Ce que montre l'accueil : la prochaine séance, les derniers e1RM,
      et une petite ligne sous le nom des autres pages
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
  const [prochaine] = seancesAFaire(bloc);
  return {
    ...communes,
    seance: prochaine ? { ...prochaine, barre: await barreDeLaSeance(blocs, prochaine.jour) } : { vide: 'Tout est fait' },
    bloc,
    suivi: derniersE1rm(blocs),
    programme: bloc.nom,
  };
}

/** La prochaine série de Squat, Bench ou Deadlift : sa charge et les disques d'un côté (v24). null si aucune charge n'est connue. */
async function barreDeLaSeance(blocs, jour) {
  const exercice = jour.exercices.find((e) => e.mouvement !== 'autre' && (e.series.length === 0 || e.series.some((serie) => !serie.faite)));
  if (!exercice) return null;
  const { estimation } = reperesExercice(indexDesExercices(blocs), jour, exercice);
  const suivante = prochaineCharge(exercice, estimation, { paliers: false });
  if (!suivante) return null;
  const { cote, manque } = montage(suivante.charge, await lireReglagesBarre());
  return { ...suivante, nom: exercice.nom, cote, legere: manque < 0 };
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

/** La séance en cours (v25) ou la prochaine : sa charge en grand, les disques, et le bouton qui l'ouvre. */
function heros({ vide, semaine, jour, barre }, bloc) {
  if (vide) {
    return `
      <section class="heros heros-vide">
        ${grandDisque()}
        <h2>${vide}</h2>
        <a class="bouton bouton-large" href="#/${bloc ? 'seance' : 'programme'}">${bloc ? 'Voir les séances' : 'Ouvrir le programme'}</a>
      </section>`;
  }
  const { faites, total } = avancement(jour);
  const enCours = etatSeance(jour) === 'en-cours';
  const infos = [enCours ? 'En cours' : 'Prochaine séance', `Semaine\u00a0${formaterNombre(semaine.numero) || '?'}`];
  if (enCours) infos.push(`${faites}/${total}\u00a0séries faites`);
  else if (jour.datePrevue) infos.push(formaterDateCourte(jour.datePrevue));
  return `
    <section class="heros">
      ${grandDisque(barre && !barre.legere ? Math.max(...barre.cote, 0) : null)}
      <h2>${htmlNom(jour.nom)}</h2>
      <p class="infos">${infos.map((info) => `<span>${info}</span>`).join('')}</p>
      ${barre ? htmlCharge(barre) : ''}
      <a class="bouton bouton-large" href="#/seance/${bloc.id}/${semaine.id}/${jour.id}" data-depuis-disque>${enCours ? 'Reprendre la séance' : 'Commencer la séance'}</a>
    </section>`;
}

function htmlCharge({ charge, exacte, libelle, nom, cote, legere }) {
  const nombre = formaterNombre(charge);
  const disques = legere ? '' : cote.length > 0 ? `${cote.map(formaterNombre).join(' + ')} par côté` : 'Barre seule';
  return `
    <p class="charge-quoi">${echapper(nom)}, ${libelle}</p>
    <p class="charge num${nombre.length > 3 ? ' longue' : ''}">${exacte ? '' : '<span class="visuellement-cache">environ </span>'}<span>${nombre}</span><small>kg</small></p>
    ${disques ? `<p class="cotes">${cote.map((d) => `<i class="jeton" data-disque="${d}"></i>`).join('')}<span class="cotes-texte">${disques}</span></p>` : ''}`;
}

/** Les exercices de la séance : cinq au plus, avec ce que demande le coach. */
function carteExercices({ jour }) {
  if (!jour?.exercices.length) return '';
  const reste = jour.exercices.length - 5;
  return `
    <section class="carte carte-exercices">
      <h2>Exercices</h2>
      <div class="exercices-accueil">
        ${jour.exercices.slice(0, 5).map((exercice) => `<div class="rang"><strong>${echapper(exercice.nom)}</strong><span class="nb">${resumePrescription({ ...exercice.prescription, chargeMax: null })}</span></div>`).join('')}
        ${reste > 0 ? `<div class="rang"><span class="texte-secondaire">et ${pluriel(reste, 'autre')}</span></div>` : ''}
      </div>
    </section>`;
}

/** Les semaines du bloc : trois lampes blanches quand toutes les séances d'une semaine sont faites (v30). */
function carteBloc(bloc) {
  if (!bloc?.semaines.length) return '';
  const { faites, total } = avancementSeances(bloc.semaines);
  return `
    <section class="carte">
      <h2>${echapper(bloc.nom)}</h2>
      <p class="texte-secondaire">${faites}/${total} séances du bloc</p>
      ${htmlSemaines(bloc)}
    </section>`;
}

/** Petite courbe des e1RM, bloc après bloc (décorative : les nombres sont écrits à côté). */
function miniCourbe(valeurs) {
  if (valeurs.length < 2) return '<span></span>';
  const [L, H, marge] = [100, 36, 5];
  const bas = Math.min(...valeurs);
  const etendue = Math.max(...valeurs) - bas || 1;
  const points = valeurs.map((v, i) => [
    (marge + (i / (valeurs.length - 1)) * (L - 2 * marge)).toFixed(1),
    (H - marge - ((v - bas) / etendue) * (H - 2 * marge)).toFixed(1),
  ]);
  const [xFin, yFin] = points.at(-1);
  return `<svg class="mini-courbe" viewBox="0 0 ${L} ${H}" aria-hidden="true"><polyline points="${points.map((p) => p.join(',')).join(' ')}"/><circle cx="${xFin}" cy="${yFin}" r="4.5"/></svg>`;
}

/** Le dernier e1RM de chaque mouvement, l'écart avec le bloc d'avant, la courbe (v22). */
function carteSuivi(mouvements) {
  if (mouvements.length === 0) return '';
  return `
    <a class="carte carte-tendances" href="#/suivi">
      <h2>Suivi</h2>
      <p class="texte-secondaire">e1RM, écart avec le bloc précédent</p>
      <div>${mouvements.map(({ nom, valeurs }) => `
        <div class="lift">
          <span class="lift-nom">${nom}</span>
          ${miniCourbe(valeurs)}
          <span class="lift-valeur"><span class="num">${valeurs.at(-1).toFixed(1).replace('.', ',')}</span>${valeurs.length > 1 ? `<small>${texteEcart(valeurs.at(-1) - valeurs.at(-2))}</small>` : ''}</span>
        </div>`).join('')}
      </div>
    </a>`;
}

function tuile(page, titre, detail, { retard = false } = {}) {
  return `
    <a class="tuile${retard ? ' en-retard' : ''}" href="#/${page}">
      ${icone(page, 26)}
      <span><strong>${titre}</strong>${detail.split(BLANC).map((ligne) => `<span>${echapper(ligne)}</span>`).join('')}</span>
    </a>`;
}

async function ecranAccueil() {
  const verset = versetDuJour();
  const infos = await informations();
  return {
    titre: 'Accueil',
    html: `
      <div class="accueil-haut">
        ${LOGO}
        <figure class="verset">
          <blockquote>${echapper(sansCoupure(verset.texte))}</blockquote>
          <figcaption>${echapper(verset.reference)}</figcaption>
        </figure>
      </div>
      ${heros(infos.seance, infos.bloc)}
      ${carteExercices(infos.seance)}
      ${carteBloc(infos.bloc)}
      ${carteSuivi(infos.suivi)}
      <nav class="tuiles" aria-label="Autres pages">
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
