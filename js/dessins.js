// FA4IT — js/dessins.js (v30)
// Les dessins partagés par plusieurs écrans : icônes, logo, grand disque de l'accueil.

const ICONES = {
  accueil: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  seance: '<path d="M2.5 12h19M6 7v10M9 5v14M15 5v14M18 7v10"/>',
  suivi: '<path d="M4 20h16M4 15l5-5 4 3 7-8"/>',
  activite: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  programme: '<path d="M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4"/>',
  historique: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  sauvegarde: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14"/>',
  retour: '<path d="M15 5l-7 7 7 7"/>',
  coche: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  video: '<path d="M4 7h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM15 11l6-3v8l-6-3"/>',
  loupe: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  record: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8 20h8"/>',
  repos: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 2.5h5"/>',
};

export function icone(nom, taille = 24, trait = 2) {
  return `<svg class="icone" width="${taille}" height="${taille}" viewBox="0 0 24 24" aria-hidden="true" stroke-width="${trait}" stroke-linecap="round" stroke-linejoin="round">${ICONES[nom]}</svg>`;
}

/** Le contour du 4 du logo, dans un carré de 100 (sert aussi à l'incrustation des vidéos). */
export const TRACE_4 = 'M57 16h15v42h11v14H72v13H56V72H17V59zM56 36L36 58h20z';

/** Le 4 du logo, sur son disque rouge. */
export const PLAQUE_4 = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#c8202c"/><circle cx="50" cy="50" r="42" fill="none" stroke="#8f1720" stroke-width="3"/><path d="${TRACE_4}" fill="#f4f1ea" fill-rule="evenodd"/></svg>`;

export const LOGO = `<span class="logo" role="img" aria-label="FA4IT">FA${PLAQUE_4}IT</span>`;

/* Le grand disque : [lumière, couleur, ombre, tranche, creux, reflet du bord, chiffres], aux couleurs IPF */
const TEINTES = {
  25: ['#e5404a', '#c8202c', '#83121b', '#6b0e16', '#a51924', '#ef6a70', '#f4f1ea'],
  20: ['#4f86d8', '#2a62b4', '#153a72', '#102c57', '#1f4f95', '#7fa8e6', '#f4f1ea'],
  15: ['#f6cf5a', '#e6b32e', '#9a7110', '#7a590b', '#c8981d', '#ffe394', '#141414'],
  10: ['#4fae6b', '#2f8a4a', '#16522a', '#0f3d1f', '#247039', '#84cf9a', '#f4f1ea'],
  5: ['#ffffff', '#f3f0e8', '#b9b4a8', '#98938a', '#dedad0', '#ffffff', '#141414'],
};

/**
 * Le disque le plus lourd de la barre, qui entre dans l'accueil par la droite.
 * Un petit disque, ou aucun : le disque rouge, sans chiffre.
 */
export function grandDisque(poids = null) {
  const connu = Object.hasOwn(TEINTES, poids ?? '');
  const [lumiere, couleur, ombre, tranche, creux, reflet, chiffres] = TEINTES[connu ? poids : 25];
  return `<svg class="grand-disque"${connu ? ` data-poids="${poids}"` : ''} viewBox="0 0 470 470" aria-hidden="true">
    <defs>
      <radialGradient id="gd-face" cx=".34" cy=".26" r=".85"><stop stop-color="${lumiere}"/><stop offset=".5" stop-color="${couleur}"/><stop offset="1" stop-color="${ombre}"/></radialGradient>
      <linearGradient id="gd-acier" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f2efe8"/><stop offset=".5" stop-color="#8f8b83"/><stop offset="1" stop-color="#d8d4cb"/></linearGradient>
      <radialGradient id="gd-reflet" cx=".22" cy=".62" r=".4"><stop stop-color="#fff" stop-opacity=".34"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <path id="gd-arc" d="M235 399A164 164 0 0 1 235 71"/>
    </defs>
    <circle cx="235" cy="235" r="233" fill="${tranche}"/>
    <circle cx="235" cy="235" r="226" fill="url(#gd-face)"/>
    <circle cx="235" cy="235" r="206" fill="none" stroke="${ombre}" stroke-width="5"/>
    <circle cx="235" cy="235" r="203" fill="none" stroke="${reflet}" stroke-opacity=".5" stroke-width="1.5"/>
    <circle class="creux" cx="235" cy="235" r="122" fill="${creux}"/>
    <circle cx="235" cy="235" r="122" fill="none" stroke="${reflet}" stroke-opacity=".45" stroke-width="1.5"/>
    ${connu ? `<text class="num" fill="${chiffres}" font-size="58"><textPath href="#gd-arc" startOffset="89%" text-anchor="middle">${poids}</textPath></text>` : ''}
    <circle cx="235" cy="235" r="58" fill="url(#gd-acier)"/>
    <circle cx="235" cy="235" r="46" fill="none" stroke="#6f6b64" stroke-width="2"/>
    <circle cx="235" cy="235" r="27" fill="#0b0b0c"/>
    <path d="M212 221a27 27 0 0 1 46 0" fill="none" stroke="#55524c" stroke-width="3"/>
    <circle cx="235" cy="235" r="226" fill="url(#gd-reflet)"/>
  </svg>`;
}
