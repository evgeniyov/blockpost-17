// Пиксельные портреты бойцов и векторные иконки интерфейса.

const PORTRAIT_DATA = {
  bars: {
    palette: {
      o: '#0a0e10',
      a: '#ffb84a',
      A: '#ffe3ae',
      s: '#d7a074',
      d: '#a97a54',
      e: '#241a15',
      b: '#3a2a22',
      c: '#2c3338',
    },
    rows: [
      '...oooo...',
      '..oaaaao..',
      '.oaaAAaao.',
      '.oaaaaaao.',
      '..osssso..',
      '..oseseso.',
      '..osssso..',
      '..obbbbo..',
      '...obbo...',
      '..occcco..',
      '.occaacco.',
      'occcaaaccc',
    ],
  },
  pill: {
    palette: {
      o: '#0a0e10',
      w: '#dbe9e4',
      W: '#ffffff',
      r: '#e04b3a',
      s: '#e0b18a',
      d: '#b18362',
      e: '#16201f',
      g: '#5fe0c0',
      c: '#26363a',
      a: '#5fe0c0',
    },
    rows: [
      '..oooooo..',
      '.owwwwwwo.',
      'owwwrrwwwo',
      'owwwrrwwwo',
      '.owwwwwwo.',
      '..osssso..',
      '..oseseso.',
      '..osssso..',
      '..oggggo..',
      '..occcco..',
      '.occaacco.',
      'occcaaaccc',
    ],
  },
  shtyr: {
    palette: {
      o: '#0a0e10',
      a: '#ff8a3d',
      A: '#ffd0ad',
      s: '#c99469',
      d: '#9c6f4b',
      e: '#16120f',
      v: '#ffd27a',
      m: '#23292c',
      c: '#333a33',
    },
    rows: [
      '...oooo...',
      '..oaaaao..',
      '.oaaAAaao.',
      '.oaaaaaao.',
      '..osssso..',
      '.ovmvvmvo.',
      '..osssso..',
      '..osssso..',
      '..oddddo..',
      '..occcco..',
      '.occaacco.',
      'occcaaaccc',
    ],
  },
  osa: {
    palette: {
      o: '#0a0e10',
      v: '#3a2e63',
      V: '#d4c4ff',
      s: '#e2b591',
      d: '#aa8164',
      e: '#19141f',
      c: '#241f36',
      a: '#b49bff',
    },
    rows: [
      '..oooooo..',
      '.ovvvvvvo.',
      '.ovvvvvvo.',
      '.ovssssvo.',
      '..ovssvo..',
      '.oVvvvvVo.',
      '..osssso..',
      '..osssso..',
      '..oddddo..',
      '..ovccvo..',
      '.ovcccccvo',
      '.ovcaaacvo',
    ],
  },
};

export function portraitSvg(opId) {
  const data = PORTRAIT_DATA[opId] || PORTRAIT_DATA.bars;
  let rects = '';
  data.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') continue;
      const fill = data.palette[ch] || '#888';
      rects += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${fill}"/>`;
    }
  });
  return `<svg class="pixel-portrait" viewBox="0 0 10 12" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true"><rect width="10" height="12" fill="#0b1114"/><rect y="9" width="10" height="3" fill="#0e161a" opacity="0.6"/>${rects}</svg>`;
}

// ── Иконки ───────────────────────────────────────────────────────────────────

const ICON_PATHS = {
  grenade: '<circle cx="12" cy="14" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.5 7.5h5M12 7.5V5M14 5l3-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M9 12.5c1 2.5 3 3.5 5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".55"/>',
  medkit: '<rect x="3" y="7" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 7V5h8v2M12 10v7M8.5 13.5h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  turret: '<path d="M5 20h14M12 20v-5M8 15h8l1.5 5h-11L8 15Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><rect x="7" y="8" width="11" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M18 10h4M9 8V5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="11" cy="11" r="1.2" fill="currentColor"/>',
  rail: '<path d="M3 12h18M12 3v18" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".45"/><circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 12 20 5.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="12" r="2" fill="currentColor"/>',
  damage: '<path d="M13.5 2.5 4.5 13.5h5.2L9 21.5l10-12h-5.5l0-7Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  armor: '<path d="M12 2.5 20 5.5v6.2c0 4.8-3.2 8-8 9.8-4.8-1.8-8-5-8-9.8V5.5l8-3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m8.5 11.5 2.5 2.6 4.6-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  reload: '<path d="M20 12a8 8 0 1 1-2.6-5.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  ability: '<path d="m12 2.8 2.5 6 6.2.5-4.7 4.1 1.5 6.1L12 16.2l-5.5 3.3 1.5-6.1L3.3 9.3l6.2-.5 2.5-6Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  medbay: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v10M7 12h10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  weapons: '<path d="M4 8h11l2-3h3v6h-4l-2 3H9v3H6v-3H4V8Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="8" cy="11" r="1" fill="currentColor"/>',
  scrap: '<path d="m12 2.8 2 4.2 4.6.6-3.4 3.2.9 4.6L12 13.1l-4.1 2.3.9-4.6L5.4 7.6l4.6-.6 2-4.2Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M5 19h14M8 22h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  skull: '<path d="M12 2.8c-4.4 0-7.6 3-7.6 7.2 0 2.8 1.3 4.7 3.2 5.8v3.1h2v-1.7h1.5v1.7h1.8v-1.7h1.5v1.7h2v-3.1c1.9-1.1 3.2-3 3.2-5.8 0-4.2-3.2-7.2-7.6-7.2Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="9" cy="10.5" r="1.5" fill="currentColor"/><circle cx="15" cy="10.5" r="1.5" fill="currentColor"/><path d="M12 13v2.4" stroke="currentColor" stroke-width="1.8"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>',
  play: '<path d="M7 4.5v15l12-7.5-12-7.5Z" fill="currentColor"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  soundOff: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m16 9 5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  arrow: '<path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  close: '<path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  warning: '<path d="M12 3 22 20H2L12 3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9v5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17" r="1.2" fill="currentColor"/>',
  retry: '<path d="M20 12a8 8 0 1 1-2.6-5.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  home: '<path d="M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  crosshair: '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>',
  shield: '<path d="M12 2.5 20 5.5v6.2c0 4.8-3.2 8-8 9.8-4.8-1.8-8-5-8-9.8V5.5l8-3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  clock: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3.5 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  flag: '<path d="M5 21V4M5 5h12l-2.5 4L17 13H5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  chevron: '<path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
};

export function iconSvg(name, cls = '') {
  const inner = ICON_PATHS[name] || ICON_PATHS.crosshair;
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" aria-hidden="true">${inner}</svg>`;
}

// Силуэты оружия для карточек арсенала и HUD.
const WEAPON_PATHS = {
  pistol:
    '<path d="M20 8h18v7H27l-2 2h-3l-2-2h-2v8h-7l1-8h-4v-7h12Z" fill="currentColor"/><path d="M27 9h4v2h-4z" fill="#0b1114" opacity=".55"/>',
  smg: '<path d="M6 9h13v6h-2v7h-6v-7H9l-2 3H3l3-9Z" fill="currentColor"/><path d="M19 10h24v4H19z" fill="currentColor"/><path d="M27 14h4v7h-4z" fill="currentColor"/><path d="M43 11h8v2h-8z" fill="currentColor"/><path d="M34 10h8v4h-8z" fill="#0b1114" opacity=".45"/>',
  shotgun:
    '<path d="M2 11 8 8l10 2h29v4H27l-1 3h-7l-2-3H9l-7 5V11Z" fill="currentColor"/><path d="M24 14h10v4H24z" fill="currentColor"/><path d="M43 12h15v2H43z" fill="currentColor"/><path d="M19 11h6v4h-6z" fill="#0b1114" opacity=".5"/>',
  rifle:
    '<path d="M1 11 7 7l4 2h12l2 3h-6v7h-6v-6h-2l-2 4H5l1-6H1Z" fill="currentColor"/><path d="M25 11h26v4H25z" fill="currentColor"/><path d="M43 12h13v2H43z" fill="currentColor"/><path d="M27 15h5v8h-5z" fill="currentColor"/><path d="M31 10h9v2h-9z" fill="#0b1114" opacity=".45"/>',
  sniper:
    '<path d="M1 12 7 8l4 2h15v5h-6v6h-6v-6h-2l-2 4H5l1-5H1Z" fill="currentColor"/><path d="M26 11h27v4H26z" fill="currentColor"/><path d="M49 12h11v2H49z" fill="currentColor"/><path d="M31 7h13v5H31z" fill="currentColor"/><path d="M35 8h5v2h-5z" fill="#0b1114" opacity=".55"/><path d="M29 15h4v7h-4z" fill="currentColor"/>',
  carbine:
    '<path d="M2 12 8 8l12 2h25v4H25l-2 4h-6l-1-4h-3l-2 4H6l1-4H2Z" fill="currentColor"/><path d="M44 11h14v2H44z" fill="currentColor"/><path d="M25 8h11v3H25z" fill="currentColor"/><path d="M28 14h4v7h-4z" fill="currentColor"/>',
  lmg:
    '<path d="M2 10 8 8h16v6h-2v2h-6l-2 4H7l1-5H2Z" fill="currentColor"/><path d="M22 9h28v5H22z" fill="currentColor"/><path d="M48 10h12v3H48z" fill="currentColor"/><path d="M26 14h10v9H26z" fill="currentColor"/><path d="M30 6h12v3H30z" fill="#0b1114" opacity=".45"/>',
  launcher:
    '<path d="M3 11 9 8h13v7h-5l-2 4H9l1-4H3Z" fill="currentColor"/><circle cx="29" cy="14" r="6" fill="currentColor"/><path d="M34 10h21v6H34z" fill="currentColor"/><path d="M55 9h4v8h-4z" fill="#ffb84a"/>',
  plasma:
    '<path d="M2 12 8 8h17v6h-4l-2 5h-6l-1-5H2Z" fill="currentColor"/><path d="M25 9h28v3H25zM25 14h28v3H25z" fill="currentColor"/><path d="M27 12h31v2H27z" fill="#6ef2ff"/><path d="M27 17h6v6h-6z" fill="#6ef2ff"/>',
  flamer:
    '<path d="M3 11 9 7h15v8H16l-1 3H9l-2-3H3Z" fill="currentColor"/><path d="M24 10h16v6H24z" fill="currentColor"/><path d="M40 11h12l3 3h-5l-2 3h-8z" fill="currentColor"/><path d="M27 16h9v7h-9z" fill="currentColor"/><path d="M51 12h4v2h-4zM56 10h3v5h-3z" fill="#ffb84a"/>',
};

export function weaponSvg(id, cls = '') {
  const inner = WEAPON_PATHS[id] || WEAPON_PATHS.pistol;
  return `<svg class="weapon-silhouette ${cls}" viewBox="0 0 64 28" fill="none" aria-hidden="true">${inner}</svg>`;
}

export function levelMiniSvg(level) {
  // Схематичная тактическая мини-карта для карточки района.
  const b = level.bounds;
  const w = 300;
  const h = 160;
  const pad = 8;
  const sx = (w - pad * 2) / (b.maxX - b.minX);
  const sz = (h - pad * 2) / (b.maxZ - b.minZ);
  const s = Math.min(sx, sz);
  const ox = pad + ((w - pad * 2) - (b.maxX - b.minX) * s) / 2;
  const oz = pad + ((h - pad * 2) - (b.maxZ - b.minZ) * s) / 2;
  const X = (x) => ox + (x - b.minX) * s;
  const Z = (z) => oz + (z - b.minZ) * s;
  let out = `<svg class="mini-map-svg" viewBox="0 0 ${w} ${h}" aria-hidden="true">`;
  out += `<rect width="${w}" height="${h}" fill="#0a1114"/>`;
  // Сетка.
  for (let gx = 0; gx <= w; gx += 20) out += `<path d="M${gx} 0V${h}" stroke="#1c2a2f" stroke-width="1" opacity=".55"/>`;
  for (let gy = 0; gy <= h; gy += 20) out += `<path d="M0 ${gy}H${w}" stroke="#1c2a2f" stroke-width="1" opacity=".55"/>`;
  // Дорога/двор.
  if (level.ground.road) {
    out += `<rect x="${X(b.minX)}" y="${Z(level.ground.road.zMin)}" width="${(b.maxX - b.minX) * s}" height="${(level.ground.road.zMax - level.ground.road.zMin) * s}" fill="#1d292e"/>`;
    out += `<path d="M${X(b.minX)} ${Z(0)}H${X(b.maxX)}" stroke="#6f6f5c" stroke-width="1.4" stroke-dasharray="7 8" opacity=".7"/>`;
    for (const cw of level.ground.crosswalks || []) {
      out += `<rect x="${X(cw.x - cw.w / 2)}" y="${Z(level.ground.road.zMin + 0.4)}" width="${cw.w * s}" height="${(level.ground.road.zMax - level.ground.road.zMin - 0.8) * s}" fill="#3b474a" opacity=".8"/>`;
    }
  } else if (level.ground.courtyard) {
    const c = level.ground.courtyard;
    out += `<rect x="${X(c.minX)}" y="${Z(c.minZ)}" width="${(c.maxX - c.minX) * s}" height="${(c.maxZ - c.minZ) * s}" fill="#1e2e33" stroke="#3c5056" stroke-width="1"/>`;
    out += `<path d="M${X(-12)} ${Z(-10.8)}H${X(12)}" stroke="#ffb84a" stroke-width="2" opacity=".25" stroke-dasharray="4 6"/>`;
  }
  // Дома и укрытия.
  for (const p of level.props) {
    if (!p.solid) continue;
    if (p.kind === 'building') {
      out += `<rect x="${X(p.x - p.w / 2)}" y="${Z(p.z - p.d / 2)}" width="${p.w * s}" height="${p.d * s}" fill="#2b3b42" stroke="#56707a" stroke-width="1"/>`;
      out += `<rect x="${X(p.x - p.w / 2) + 3}" y="${Z(p.z - p.d / 2) + 3}" width="${p.w * s - 6}" height="${Math.min(8, p.d * s * 0.3)}" fill="#4f6b74" opacity=".45"/>`;
    } else if (p.kind === 'fence') {
      out += `<rect x="${X(p.x - p.w / 2)}" y="${Z(p.z - p.d / 2)}" width="${Math.max(1.5, p.w * s)}" height="${Math.max(1.5, p.d * s)}" fill="#657a80"/>`;
    } else {
      out += `<rect x="${X(p.x - p.w / 2)}" y="${Z(p.z - p.d / 2)}" width="${Math.max(2, p.w * s)}" height="${Math.max(2, p.d * s)}" fill="${p.kind === 'car' || p.kind === 'bus' ? '#7d6c4e' : '#4a5c62'}" stroke="#0c1417" stroke-width=".6"/>`;
    }
  }
  // Точки прорыва.
  for (const sp of level.spawns) {
    out += `<g transform="translate(${X(sp.x)},${Z(sp.z)})"><path d="M-3.5-3.5 3.5 3.5M3.5-3.5-3.5 3.5" stroke="#ff5a3c" stroke-width="1.8" stroke-linecap="round"/></g>`;
  }
  // Рамка и метки.
  out += `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" fill="none" stroke="#3a4a50" stroke-width="1.4"/>`;
  out += `<path d="M2 18V2h16M${w - 18} 2h16v16M${w - 2} ${h - 18}v16h-16M18 ${h - 2}H2v-16" fill="none" stroke="#ffb84a" stroke-width="2" opacity=".7"/>`;
  out += `<text x="${w - 12}" y="${h - 12}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="9" fill="#7f9399">${level.code} / ${Math.round(b.maxX - b.minX)}×${Math.round(b.maxZ - b.minZ)} М</text>`;
  out += '</svg>';
  return out;
}
