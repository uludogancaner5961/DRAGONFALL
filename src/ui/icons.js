// Satır içi SVG ikonlar (harici görsel gerektirmez)
const P = {
  sword: '<path d="M19 3l-8.5 8.5-1.5-1.5L17.5 1.5H19zM9 11.5l3.5 3.5-1.5 1.5-1.2-1.2L6 19l-1.5-1.5 3.7-3.8L7 12.5z" fill="currentColor"/><path d="M4 20l2-2" stroke="currentColor" stroke-width="2"/>',
  heavy: '<path d="M12 2l2.5 6.5L21 9l-5 4.5L17.5 21 12 17l-5.5 4L8 13.5 3 9l6.5-.5z" fill="currentColor"/>',
  helmet: '<path d="M12 3C7 3 4 7 4 12v6h4v-5h8v5h4v-6c0-5-3-9-8-9zm-1 7H8V8h3zm5 0h-3V8h3z" fill="currentColor"/>',
  armor: '<path d="M8 3l4 2 4-2 4 3-2 5v9H6v-9L4 6z" fill="currentColor"/>',
  gloves: '<path d="M8 21V11l-2-4V4h2v3l1 1V3h2v5h1V2h2v6h1V4h2v9l-2 3v5z" fill="currentColor"/>',
  boots: '<path d="M7 3h6v9l6 3v4H5v-4l2-1z" fill="currentColor"/>',
  ring: '<circle cx="12" cy="14" r="6" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M9 6l3-4 3 4-3 2z" fill="currentColor"/>',
  necklace: '<path d="M5 3c0 7 3 10 7 10s7-3 7-10" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 13l3 4-3 5-3-5z" fill="currentColor"/>',
  potion: '<path d="M9 2h6v2h-1v4l5 7c1 3-1 7-5 7h-4c-4 0-6-4-5-7l5-7V4H9z" fill="currentColor"/>',
  gem: '<path d="M6 3h12l4 6-10 12L2 9z" fill="currentColor"/>',
  coin: '<circle cx="12" cy="12" r="8" fill="currentColor"/>',
  dodge: '<path d="M4 18c4-1 6-4 7-8M10 20c4-1 7-5 8-10" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M15 6l4-2 0 5z" fill="currentColor"/>',
  // yetenekler
  shadowSlash: '<path d="M3 20C8 18 17 11 21 3c-1 7-6 14-14 18z" fill="currentColor"/><path d="M4 14c4-1 8-4 11-8" stroke="currentColor" stroke-width="1.5" fill="none" opacity=".6"/>',
  flameBurst: '<path d="M12 2c1 4 6 6 6 12a6 6 0 01-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-9z" fill="currentColor"/>',
  phantomDash: '<path d="M3 6l6 6-6 6M10 6l6 6-6 6M17 6l4 6-4 6" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linejoin="round"/>',
  lightningStrike: '<path d="M13 2L4 14h6l-2 8 10-13h-6z" fill="currentColor"/>',
  shadowSummon: '<path d="M12 2a7 7 0 00-7 7v4l-2 3h4v5h10v-5h4l-2-3V9a7 7 0 00-7-7zm-3 9a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm6 0a1.5 1.5 0 110-3 1.5 1.5 0 010 3z" fill="currentColor"/>',
  dragonsWrath: '<path d="M2 12c3-6 9-9 15-8l5-2-2 5c1 3 0 7-3 9l2 4-5-2c-4 1-8 0-12-6zm13-3a1 1 0 100-2 1 1 0 000 2z" fill="currentColor"/>',
  lock: '<path d="M7 10V7a5 5 0 0110 0v3h2v11H5V10zm2 0h6V7a3 3 0 00-6 0z" fill="currentColor"/>',
};

export const SLOT_ICON = { weapon: 'sword', helmet: 'helmet', armor: 'armor', gloves: 'gloves', boots: 'boots', ring: 'ring', necklace: 'necklace' };

export function icon(name, color) {
  const body = P[name] || P.gem;
  return `<svg viewBox="0 0 24 24" ${color ? `style="color:${color}"` : ''}>${body}</svg>`;
}

export function itemIcon(it) {
  if (it.kind === 'equip') return icon(SLOT_ICON[it.slot]);
  if (it.kind === 'consumable') return icon('potion');
  return icon('gem');
}
