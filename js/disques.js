// FA 4 IT — js/disques.js
// « Disques » (v22) : quels disques mettre de chaque côté de la barre pour une charge.
// Une petite fenêtre s'ouvre depuis un exercice de la séance, avec un dessin de la barre
// et les charges de l'exercice (échauffement et séries) à portée de pouce.
//
// Les couleurs sont celles des disques de compétition IPF (--disque-… dans styles.css).

import { lireReglage, ecrireReglage } from './db.js';
import { lireNombre } from './modele.js';
import { echapper, formaterNombre } from './ui.js';

const CLE_REGLAGES = 'reglagesBarre';
const DISQUES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5, 0.25];   // kg, du plus lourd au plus léger
const BARRES = [20, 15, 10, 25];                             // kg
const COLLIERS = 5;                                          // kg : la paire de stop-disques de compétition
const REGLAGES_PAR_DEFAUT = { barre: 20, colliers: false, disques: [25, 20, 15, 10, 5, 2.5, 1.25] };

/**
 * Disques d'un côté, du plus lourd au plus léger.
 * Renvoie { cote: [25, 25, 5], manque } ; « manque » (kg, au total) est ce que l'on ne peut
 * pas charger avec les disques disponibles. Négatif : la charge est plus légère que la barre.
 */
export function montage(charge, { barre, colliers, disques }) {
  let reste = Math.round((charge - barre - (colliers ? COLLIERS : 0)) * 1000);   // en grammes : pas d'erreur d'arrondi
  if (reste < 0) return { cote: [], manque: reste / 1000 };
  const cote = [];
  for (const disque of DISQUES.filter((d) => disques.includes(d))) {
    while (reste >= disque * 2000) {
      cote.push(disque);
      reste -= disque * 2000;
    }
  }
  return { cote, manque: reste / 1000 };
}

function htmlBarre(charge, reglages) {
  if (charge === null || charge === undefined) return '<p class="texte-secondaire">Tapez une charge.</p>';
  const { cote, manque } = montage(charge, reglages);
  const colliers = reglages.colliers ? `, stop-disques ${formaterNombre(COLLIERS / 2)}\u00a0kg` : '';
  if (manque < 0) {
    return `<p class="alerte">Plus léger que la barre (${formaterNombre(reglages.barre)}\u00a0kg${colliers}).</p>`;
  }
  const texte = cote.length > 0 ? cote.map(formaterNombre).join(' + ') : 'Barre seule';
  const dessin = cote.map((d) => `
    <span class="disque" data-disque="${d}"><span class="disque-forme"></span><span class="disque-poids">${formaterNombre(d)}</span></span>`).join('');
  return `
    <div class="barre-dessin" aria-hidden="true"><span class="barre-manchon"></span>${dessin}<span class="barre-bout"></span></div>
    <p class="montage-texte"><span class="etiquette-chiffre">Par côté</span><strong>${texte}</strong></p>
    ${manque > 0 ? `<p class="alerte">Il manque ${formaterNombre(manque)}\u00a0kg : pas de disque assez léger. Au plus près : ${formaterNombre(charge - manque)}\u00a0kg.</p>` : ''}
  `;
}

/**
 * Ouvre la fenêtre. charges : [{ charge, libelle }], les charges de l'exercice ;
 * choisie : celle à montrer d'abord.
 */
export async function ouvrirDisques({ titre, charges, choisie }) {
  const reglages = { ...REGLAGES_PAR_DEFAUT, ...(await lireReglage(CLE_REGLAGES, {})) };
  const boite = document.createElement('dialog');
  boite.className = 'boite-dialogue boite-disques';
  boite.setAttribute('aria-labelledby', 'titre-disques');
  boite.innerHTML = `
    <div class="boite-contenu">
      <div class="boite-entete">
        <div>
          <h2 id="titre-disques">Disques</h2>
          <p class="texte-secondaire">${echapper(titre)}</p>
        </div>
        <button class="bouton-rond bouton-rond-plat" type="button" data-fermer aria-label="Fermer">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14" fill="none" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="groupe">
        <label class="etiquette" for="charge-disques">Charge totale (kg)</label>
        <input id="charge-disques" class="champ champ-charge" type="text" inputmode="decimal" autocomplete="off" value="${formaterNombre(choisie)}">
      </div>
      ${charges.length > 1 ? `<div class="puces-charges" role="group" aria-label="Charges de l’exercice">
        ${charges.map(({ charge, libelle }) => `<button class="puce-charge" type="button" data-charge="${charge}"><strong>${formaterNombre(charge)}</strong><small>${echapper(libelle)}</small></button>`).join('')}
      </div>` : ''}
      <div class="montage" role="status"></div>
      <details class="details">
        <summary>Barre et disques disponibles</summary>
        <div class="pile">
          <div class="groupe">
            <label class="etiquette" for="barre-disques">Barre</label>
            <span class="choix"><select id="barre-disques" class="champ">${BARRES.map((b) => `<option value="${b}"${b === reglages.barre ? ' selected' : ''}>${b} kg</option>`).join('')}</select></span>
          </div>
          <label class="ligne-reglage">
            <span class="ligne-reglage-texte"><strong>Stop-disques lourds</strong><span class="texte-secondaire">2 × 2,5 kg, comme en compétition.</span></span>
            <input id="colliers-disques" type="checkbox" role="switch" class="interrupteur"${reglages.colliers ? ' checked' : ''}>
          </label>
          <div class="puces-charges" role="group" aria-label="Disques disponibles">
            ${DISQUES.map((d) => `<button class="puce-charge" type="button" data-disponible="${d}" aria-pressed="${reglages.disques.includes(d)}">${formaterNombre(d)}</button>`).join('')}
          </div>
        </div>
      </details>
    </div>`;
  document.body.append(boite);

  const champ = boite.querySelector('#charge-disques');
  const dessiner = () => {
    const charge = lireNombre(champ.value);
    boite.querySelector('.montage').innerHTML = htmlBarre(charge, reglages);
    for (const puce of boite.querySelectorAll('[data-charge]')) {
      puce.setAttribute('aria-pressed', String(Number(puce.dataset.charge) === charge));
    }
  };
  const garder = () => {
    dessiner();
    ecrireReglage(CLE_REGLAGES, reglages).catch((erreur) => console.warn('Réglages de la barre :', erreur));
  };

  champ.addEventListener('input', dessiner);
  boite.querySelector('#barre-disques').addEventListener('change', ({ target }) => {
    reglages.barre = Number(target.value);
    garder();
  });
  boite.querySelector('#colliers-disques').addEventListener('change', ({ target }) => {
    reglages.colliers = target.checked;
    garder();
  });
  boite.addEventListener('click', ({ target }) => {
    const puce = target.closest('.puce-charge');
    if (puce?.dataset.charge) {
      champ.value = formaterNombre(Number(puce.dataset.charge));
      dessiner();
    } else if (puce) {
      const disque = Number(puce.dataset.disponible);
      const dispo = !reglages.disques.includes(disque);
      reglages.disques = dispo ? [...reglages.disques, disque] : reglages.disques.filter((d) => d !== disque);
      puce.setAttribute('aria-pressed', String(dispo));
      garder();
    } else if (target === boite || target.closest('[data-fermer]')) {
      boite.close();   // croix, ou appui en dehors de la fenêtre
    }
  });
  // Retour en arrière (geste de l'iPhone) : la fenêtre ne reste pas sur l'écran suivant
  const fermer = () => boite.close();
  window.addEventListener('hashchange', fermer);
  boite.addEventListener('close', () => {
    window.removeEventListener('hashchange', fermer);
    boite.remove();
  });

  dessiner();
  boite.showModal();
  boite.querySelector('[data-fermer]').focus();   // sans ouvrir le clavier
}
