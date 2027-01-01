// FA4IT — js/lampes.js (v30)
// Les trois lampes blanches, comme à la barre en compétition : elles s'allument quand toutes
// les séances d'une semaine (ou d'un bloc) sont faites. Un trait de craie par séance dessous.

import { echapper, formaterNombre, pluriel } from './ui.js';

const faites = (jours) => jours.filter((jour) => jour.dateRealisee).length;

/** Vrai si la semaine a des séances et qu'elles sont toutes faites. */
export function semaineComplete(semaine) {
  return semaine.jours.length > 0 && faites(semaine.jours) === semaine.jours.length;
}

export function lampes(allumees) {
  return `<span class="lampes${allumees ? ' on' : ''}" aria-hidden="true"><i></i><i></i><i></i></span>`;
}

/** Les semaines d'un bloc, côte à côte : les lampes, un trait par séance, le numéro. */
export function htmlSemaines(bloc) {
  return `<div class="semaines">${bloc.semaines.map((semaine) => {
    const fait = faites(semaine.jours);
    const complete = semaineComplete(semaine);
    const numero = formaterNombre(semaine.numero) || '?';
    const dit = `Semaine ${numero}, ${pluriel(fait, 'séance faite', 'séances faites')} sur ${semaine.jours.length}${complete ? ', semaine validée' : ''}`;
    return `<div role="img" aria-label="${echapper(dit)}">${lampes(complete)}<span class="batons">${
      semaine.jours.map((jour) => `<i${jour.dateRealisee ? '' : ' class="non"'}></i>`).join('')}</span><span>Sem. ${numero}</span></div>`;
  }).join('')}</div>`;
}

/** « Semaine 4 validée », en plein écran : les lampes s'allument une à une. Se résout quand on la ferme. */
export function montrerSemaineValidee(semaine) {
  return new Promise((fini) => {
    const boite = document.createElement('dialog');
    boite.className = 'valide';
    boite.setAttribute('aria-labelledby', 'valide-titre');
    boite.innerHTML = `
      <span class="valide-lampes" aria-hidden="true"><i style="--i:0"></i><i style="--i:1"></i><i style="--i:2"></i></span>
      <div class="valide-texte">
        <h2 id="valide-titre">Semaine\u00a0${formaterNombre(semaine.numero) || ''} validée</h2>
        <p>${pluriel(faites(semaine.jours), 'séance')} sur ${semaine.jours.length}</p>
      </div>
      <button class="bouton" type="button">Continuer</button>`;
    boite.querySelector('button').addEventListener('click', () => boite.close());
    boite.addEventListener('close', () => { boite.remove(); fini(); });
    document.body.append(boite);
    boite.showModal();
  });
}
