/**
 * Crisp, 100% self-contained procedural SVG graphics for all Saboteur cards,
 * tools, dwarves, gold nuggets, and UI icons. Zero external image dependencies.
 */

let _svgUid = 1;

// ---------------------------------------------------------------------------
// Inline Tool & UI Icons (24x24)
// ---------------------------------------------------------------------------
export function renderToolSvg(tool, { broken = false, size = 24, tone = 'status' } = {}) {
  let inner = '';

  const palette =
    tone === 'amber'
      ? {
          stroke: '#fde68a',
          accent: '#f59e0b',
          fill: '#fef08a',
          handle: '#b45309',
          body: '#94a3b8',
          wheel: '#1e293b',
          flame: '#f59e0b',
          ore: '#fbbf24',
        }
      : broken
      ? {
          stroke: '#fecaca',
          accent: '#ef4444',
          fill: '#7f1d1d',
          handle: '#f87171',
          body: '#991b1b',
          wheel: '#450a0a',
          flame: null,
          ore: '#dc2626',
        }
      : {
          stroke: '#a7f3d0',
          accent: '#10b981',
          fill: '#34d399',
          handle: '#34d399',
          body: '#059669',
          wheel: '#064e3b',
          flame: '#ecfdf5',
          ore: '#6ee7b7',
        };

  if (tool === 'pickaxe') {
    inner = `
      <path d="M4.5 19.5 L14.2 9.8" stroke="${palette.handle}" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M6.2 5.2 C10.8 3.8, 16.8 6.8, 19.8 12.8 C17 11.4, 14.5 11.1, 12.8 11.3 C12.1 9.4, 10 7.3, 6.2 5.2 Z" fill="${palette.stroke}" stroke="${palette.accent}" stroke-width="1.35" stroke-linejoin="round"/>
    `;
  } else if (tool === 'lantern') {
    inner = `
      <path d="M9 5.5 C9 3.3 15 3.3 15 5.5" fill="none" stroke="${palette.stroke}" stroke-width="1.7" stroke-linecap="round"/>
      <rect x="7.2" y="5.5" width="9.6" height="2.4" rx="1" fill="${palette.accent}" stroke="${palette.stroke}" stroke-width="0.6"/>
      <path d="M8.2 8 L7 17.5 L17 17.5 L15.8 8 Z" fill="${palette.fill}" fill-opacity="${broken ? '0.65' : '0.32'}" stroke="${palette.stroke}" stroke-width="1.5" stroke-linejoin="round"/>
      <line x1="10.4" y1="8.2" x2="9.8" y2="17.3" stroke="${palette.stroke}" stroke-width="0.9" opacity="0.55"/>
      <line x1="13.6" y1="8.2" x2="14.2" y2="17.3" stroke="${palette.stroke}" stroke-width="0.9" opacity="0.55"/>
      ${palette.flame ? `<ellipse cx="12" cy="13" rx="2.1" ry="3.1" fill="${palette.flame}"/>` : ''}
      <rect x="6.5" y="17.5" width="11" height="2.6" rx="1" fill="${palette.accent}" stroke="${palette.stroke}" stroke-width="0.6"/>
    `;
  } else if (tool === 'cart') {
    inner = `
      <path d="M7.5 8.5 L10 5.5 L14.5 6 L16.8 8.5 Z" fill="${palette.ore}"/>
      <path d="M3.8 8.5 L20.2 8.5 L17.8 15.6 L6.2 15.6 Z" fill="${palette.body}" stroke="${palette.stroke}" stroke-width="1.5" stroke-linejoin="round"/>
      <line x1="5.2" y1="11.6" x2="18.8" y2="11.6" stroke="${palette.stroke}" stroke-width="0.9" opacity="0.5"/>
      <circle cx="8.3" cy="18.3" r="2.3" fill="${palette.wheel}" stroke="${palette.stroke}" stroke-width="1.5"/>
      <circle cx="15.7" cy="18.3" r="2.3" fill="${palette.wheel}" stroke="${palette.stroke}" stroke-width="1.5"/>
    `;
  }

  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" class="svg-icon" aria-hidden="true">${inner}</svg>`;
}

export function renderIconSvg(name, size = 18) {
  const paths = {
    lock: '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none" stroke="currentColor" stroke-width="2"/>',
    rotate: '<path d="M21 12a9 9 0 1 1-2.64-6.36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><polyline points="21 3 21 9 15 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    sound_on: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    sound_off: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><line x1="23" y1="9" x2="17" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="17" y1="9" x2="23" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    music_on: '<path d="M9 18V5l12-2v13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="16" r="3" fill="none" stroke="currentColor" stroke-width="2"/>',
    music_off: '<path d="M9 18V9.5M9 5l12-2v9.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="16" r="3" fill="none" stroke="currentColor" stroke-width="2"/><line x1="2" y1="2" x2="22" y2="22" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    clock: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><polyline points="12 7 12 12 15.5 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" fill="none" stroke="currentColor" stroke-width="2"/>',
    log: '<line x1="8" y1="6" x2="21" y2="6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="8" y1="12" x2="21" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="8" y1="18" x2="21" y2="18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="4" cy="6" r="1.2" fill="currentColor"/><circle cx="4" cy="12" r="1.2" fill="currentColor"/><circle cx="4" cy="18" r="1.2" fill="currentColor"/>',
    eye: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/>',
    eye_off: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="1" y1="1" x2="23" y2="23" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    crown: '<path d="M2 18l2-11 5 4 3-6 3 6 5-4 2 11H2z" fill="currentColor"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" fill="none" stroke="currentColor" stroke-width="2"/>',
    trash: '<polyline points="3 6 5 6 21 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 0V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    center: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    cards: '<rect x="6" y="4" width="12" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 8v10a2 2 0 0 0 2 2h9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    deck: '<rect x="7" y="3" width="12" height="15" rx="2" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.9"/><path d="M4 7v11a2 2 0 0 0 2 2h9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M13 8.2 L15.5 10.5 L13 12.8 L10.5 10.5 Z" fill="currentColor"/>',
    nugget: '<polygon points="12,3 20,8 18,18 11,21 4,16 6,7" fill="#fbbf24" stroke="#b45309" stroke-width="1.5"/><polygon points="12,3 17,9 12,13 7,8" fill="#fef08a" opacity="0.7"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" class="svg-icon" aria-hidden="true">${paths[name] || ''}</svg>`;
}

// ---------------------------------------------------------------------------
// Path Card SVG (100 x 140) — drawn in base 0° orientation (CSS rotates 180°)
// ---------------------------------------------------------------------------
export function renderPathCardSvg(card) {
  if (card.isGoal && !card.revealed) {
    return renderGoalBackSvg(card.goalIndex, card.peekedByMe ? card.peekedGoalType : null);
  }

  const { N, E, S, W } = card.openings || {};
  const isConnected = Boolean(card.connected);
  const isStart = Boolean(card.isStart);
  const isGoldGoal = card.isGoal && card.goalType === 'gold';
  const isStoneGoal = card.isGoal && card.goalType === 'stone';

  const uid = _svgUid++;

  // Rich basalt stone backdrop with subtle rock facets
  let svg = `<svg viewBox="0 0 100 140" class="card-svg" aria-hidden="true">
    <defs>
      <linearGradient id="rockGrad_${uid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#2b2633"/>
        <stop offset="50%" stop-color="#1e1b26"/>
        <stop offset="100%" stop-color="#14121b"/>
      </linearGradient>
      <linearGradient id="tunnelDirt_${uid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#caa067"/>
        <stop offset="50%" stop-color="#a87c45"/>
        <stop offset="100%" stop-color="#875d2f"/>
      </linearGradient>
      <radialGradient id="goldGlow_${uid}" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fef08a" stop-opacity="0.95"/>
        <stop offset="55%" stop-color="#f59e0b" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#78350f" stop-opacity="0"/>
      </radialGradient>
    </defs>

    <!-- Base Stone Cavern -->
    <rect x="0" y="0" width="100" height="140" rx="7" fill="url(#rockGrad_${uid})"/>
    <!-- Faceted rock texture -->
    <polygon points="0,0 32,0 24,26 0,20" fill="#352f40" opacity="0.45"/>
    <polygon points="72,0 100,0 100,28 76,22" fill="#322d3d" opacity="0.4"/>
    <polygon points="0,112 26,118 22,140 0,140" fill="#322d3d" opacity="0.4"/>
    <polygon points="75,116 100,110 100,140 70,140" fill="#352f40" opacity="0.45"/>
    <circle cx="16" cy="36" r="4" fill="#131019" opacity="0.5"/>
    <circle cx="84" cy="105" r="5" fill="#131019" opacity="0.45"/>
    <circle cx="82" cy="34" r="3" fill="#3f384d" opacity="0.4"/>
    <circle cx="18" cy="106" r="3.5" fill="#3f384d" opacity="0.35"/>
  `;

  // Tunnel geometry constants (center = 50, 70; tunnel width = 34)
  const TW = 34;
  const BORDER = 42;
  const cx = 50;
  const cy = 70;

  // Draw tunnel arms — dark earth outline first, then warm sandy path
  const drawArms = (color, width, shortenForDeadEnd) => {
    const out = [];
    const half = width / 2;
    if (shortenForDeadEnd) {
      // Dead-end stubs stop well short of the center (so there is a clear stone barrier!)
      if (N) out.push(`<rect x="${cx - half}" y="0" width="${width}" height="44" rx="4" fill="${color}"/>`);
      if (S) out.push(`<rect x="${cx - half}" y="96" width="${width}" height="44" rx="4" fill="${color}"/>`);
      if (W) out.push(`<rect x="0" y="${cy - half}" width="33" height="${width}" rx="4" fill="${color}"/>`);
      if (E) out.push(`<rect x="67" y="${cy - half}" width="33" height="${width}" rx="4" fill="${color}"/>`);
    } else {
      // Check if it's a pure curve (exactly 2 perpendicular dirs) for sleek curved rendering!
      const openCount = [N, E, S, W].filter(Boolean).length;
      const isCurve = openCount === 2 && !((N && S) || (E && W));
      if (isCurve) {
        let d = '';
        if (N && E) d = `M ${cx} 0 L ${cx} ${cy - 18} Q ${cx} ${cy} ${cx + 18} ${cy} L 100 ${cy}`;
        if (N && W) d = `M ${cx} 0 L ${cx} ${cy - 18} Q ${cx} ${cy} ${cx - 18} ${cy} L 0 ${cy}`;
        if (S && E) d = `M ${cx} 140 L ${cx} ${cy + 18} Q ${cx} ${cy} ${cx + 18} ${cy} L 100 ${cy}`;
        if (S && W) d = `M ${cx} 140 L ${cx} ${cy + 18} Q ${cx} ${cy} ${cx - 18} ${cy} L 0 ${cy}`;
        out.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="butt" stroke-linejoin="round"/>`);
      } else {
        if (N) out.push(`<rect x="${cx - half}" y="0" width="${width}" height="${cy + half}" fill="${color}"/>`);
        if (S) out.push(`<rect x="${cx - half}" y="${cy - half}" width="${width}" height="${140 - (cy - half)}" fill="${color}"/>`);
        if (W) out.push(`<rect x="0" y="${cy - half}" width="${cx + half}" height="${width}" fill="${color}"/>`);
        if (E) out.push(`<rect x="${cx - half}" y="${cy - half}" width="${100 - (cx - half)}" height="${width}" fill="${color}"/>`);
        out.push(`<circle cx="${cx}" cy="${cy}" r="${half}" fill="${color}"/>`);
      }
    }
    return out.join('');
  };

  const isDead = !isConnected;
  // Dark rocky cavern rim around tunnel
  svg += drawArms('#422e1b', BORDER, isDead);
  // Warm sandy tunnel floor
  svg += drawArms(`url(#tunnelDirt_${uid})`, TW, isDead);

  // Subtle mine rail sleepers / timber beams on open tunnels
  if (!isDead) {
    const beamColor = '#6b4723';
    if (N) {
      svg += `<rect x="36" y="14" width="28" height="3.5" rx="1.5" fill="${beamColor}" opacity="0.65"/>`;
      svg += `<rect x="36" y="32" width="28" height="3.5" rx="1.5" fill="${beamColor}" opacity="0.5"/>`;
    }
    if (S) {
      svg += `<rect x="36" y="104" width="28" height="3.5" rx="1.5" fill="${beamColor}" opacity="0.5"/>`;
      svg += `<rect x="36" y="122" width="28" height="3.5" rx="1.5" fill="${beamColor}" opacity="0.65"/>`;
    }
    if (W) {
      svg += `<rect x="12" y="56" width="3.5" height="28" rx="1.5" fill="${beamColor}" opacity="0.65"/>`;
    }
    if (E) {
      svg += `<rect x="84.5" y="56" width="3.5" height="28" rx="1.5" fill="${beamColor}" opacity="0.65"/>`;
    }
    // Warm center lantern dot for open tunnels
    if (!isStart && !isGoldGoal && !isStoneGoal) {
      svg += `<circle cx="${cx}" cy="${cy}" r="4.5" fill="#fde68a" opacity="0.25"/>`;
    }
  } else {
    // Dead-end central rockfall barricade & warning X beams so it's 100% unmistakable!
    svg += `
      <g>
        <polygon points="34,54 50,44 67,53 71,72 62,92 40,94 29,76" fill="#2c2536" stroke="#524663" stroke-width="2"/>
        <polygon points="40,58 55,51 64,64 56,82 41,80 35,68" fill="#3f364d"/>
        <polygon points="47,62 58,64 55,76 44,74" fill="#1b1624"/>
        <!-- Timber barricade cross -->
        <line x1="39" y1="59" x2="61" y2="81" stroke="#dc2626" stroke-width="4" stroke-linecap="round" opacity="0.9"/>
        <line x1="61" y1="59" x2="39" y2="81" stroke="#dc2626" stroke-width="4" stroke-linecap="round" opacity="0.9"/>
        <line x1="39" y1="59" x2="61" y2="81" stroke="#fca5a5" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="61" y1="59" x2="39" y2="81" stroke="#fca5a5" stroke-width="1.3" stroke-linecap="round"/>
      </g>
    `;
  }

  // Start Card: Iconic wooden mining ladder descending from surface!
  if (isStart) {
    svg += `
      <circle cx="50" cy="70" r="24" fill="url(#goldGlow_${uid})" opacity="0.55"/>
      <g transform="translate(34, 43)">
        <rect x="3" y="2" width="5" height="50" rx="2" fill="#78350f" stroke="#451a03" stroke-width="1.2"/>
        <rect x="24" y="2" width="5" height="50" rx="2" fill="#78350f" stroke="#451a03" stroke-width="1.2"/>
        <rect x="5" y="9" width="22" height="4.2" rx="1.5" fill="#d97706" stroke="#451a03" stroke-width="0.8"/>
        <rect x="5" y="20" width="22" height="4.2" rx="1.5" fill="#d97706" stroke="#451a03" stroke-width="0.8"/>
        <rect x="5" y="31" width="22" height="4.2" rx="1.5" fill="#d97706" stroke="#451a03" stroke-width="0.8"/>
        <rect x="5" y="42" width="22" height="4.2" rx="1.5" fill="#d97706" stroke="#451a03" stroke-width="0.8"/>
      </g>
      <rect x="24" y="106" width="52" height="16" rx="8" fill="#0f172a" fill-opacity="0.88" stroke="#f59e0b" stroke-width="1.2"/>
      <text x="50" y="117.5" text-anchor="middle" fill="#fde68a" font-size="9.5" font-weight="800" font-family="system-ui, sans-serif">INICIO</text>
    `;
  }

  // Revealed Gold Treasure Goal Card!
  if (isGoldGoal) {
    svg += `
      <circle cx="50" cy="70" r="38" fill="url(#goldGlow_${uid})"/>
      <!-- Mound of gleaming gold nuggets -->
      <g transform="translate(0, 4)">
        <polygon points="24,84 36,62 52,58 68,64 78,84 65,94 35,94" fill="#d97706" stroke="#78350f" stroke-width="1.6"/>
        <polygon points="34,76 44,54 58,52 67,72 54,84 38,83" fill="#fbbf24" stroke="#92400e" stroke-width="1.4"/>
        <polygon points="43,66 51,48 61,56 57,72 45,73" fill="#fef08a"/>
        <polygon points="29,82 37,70 46,75 43,87 32,88" fill="#fcd34d" stroke="#92400e" stroke-width="1"/>
        <polygon points="56,82 65,70 75,77 70,88 58,88" fill="#f59e0b" stroke="#78350f" stroke-width="1"/>
      </g>
      <!-- Sparkles -->
      <path d="M28 48 L30 42 L32 48 L38 50 L32 52 L30 58 L28 52 L22 50 Z" fill="#fef9c3"/>
      <path d="M72 44 L73.5 39 L75 44 L80 45.5 L75 47 L73.5 52 L72 47 L67 45.5 Z" fill="#fef08a"/>
      <rect x="20" y="108" width="60" height="17" rx="8" fill="#451a03" fill-opacity="0.92" stroke="#fbbf24" stroke-width="1.5"/>
      <text x="50" y="120" text-anchor="middle" fill="#fef08a" font-size="9.5" font-weight="900" font-family="system-ui, sans-serif">¡TESORO!</text>
    `;
  }

  // Revealed Stone / Coal Goal Card!
  if (isStoneGoal) {
    svg += `
      <!-- Jagged coal/stone boulder sitting beside the curve -->
      <g transform="translate(0, 6)">
        <polygon points="54,78 70,70 86,82 82,102 62,106 48,94" fill="#3f3f46" stroke="#18181b" stroke-width="1.8"/>
        <polygon points="58,81 70,75 80,84 74,96 60,95" fill="#52525b"/>
        <polygon points="64,84 73,82 75,90 66,92" fill="#71717a"/>
      </g>
      <rect x="22" y="110" width="56" height="16" rx="8" fill="#18181b" fill-opacity="0.9" stroke="#71717a" stroke-width="1.2"/>
      <text x="50" y="121.5" text-anchor="middle" fill="#d4d4d8" font-size="9" font-weight="800" font-family="system-ui, sans-serif">PIEDRA</text>
    `;
  }

  // Subtle card border
  svg += `<rect x="1" y="1" width="98" height="138" rx="6.5" fill="none" stroke="${
    isGoldGoal ? '#fbbf24' : isStart ? '#f59e0b' : '#4b4458'
  }" stroke-width="${isGoldGoal || isStart ? 2.2 : 1.5}"/></svg>`;

  return svg;
}

export function renderGoalBackSvg(goalIndex = 0, peekedGoalType = null) {
  const uid = _svgUid++;
  const roman = ['I', 'II', 'III'][goalIndex] || '?';
  const peekBadge =
    peekedGoalType === 'gold'
      ? `<rect x="14" y="104" width="72" height="22" rx="11" fill="#451a03" stroke="#fbbf24" stroke-width="1.8"/>
         <text x="50" y="118.5" text-anchor="middle" fill="#fef08a" font-size="9.5" font-weight="900" font-family="system-ui, sans-serif">★ ORO (TÚ)</text>`
      : peekedGoalType === 'stone'
      ? `<rect x="14" y="104" width="72" height="22" rx="11" fill="#1e293b" stroke="#94a3b8" stroke-width="1.6"/>
         <text x="50" y="118.5" text-anchor="middle" fill="#cbd5e1" font-size="9" font-weight="800" font-family="system-ui, sans-serif">◆ PIEDRA</text>`
      : `<text x="50" y="120" text-anchor="middle" fill="#a8a29e" font-size="9" font-weight="700" letter-spacing="1.2" font-family="system-ui, sans-serif">META ${roman}</text>`;

  return `<svg viewBox="0 0 100 140" class="card-svg" aria-hidden="true">
    <defs>
      <linearGradient id="goalBackBg_${uid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#292235"/>
        <stop offset="100%" stop-color="#14101c"/>
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="100" height="140" rx="7" fill="url(#goalBackBg_${uid})"/>
    <rect x="6" y="6" width="88" height="128" rx="5" fill="none" stroke="#d97706" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.65"/>
    <!-- Ornate mine arch -->
    <path d="M24 94 L24 52 C24 32, 76 32, 76 52 L76 94 Z" fill="#1b1626" stroke="#f59e0b" stroke-width="2" opacity="0.85"/>
    <circle cx="50" cy="64" r="19" fill="#2e2318" stroke="#fbbf24" stroke-width="1.6"/>
    <text x="50" y="73" text-anchor="middle" fill="#fbbf24" font-size="28" font-weight="900" font-family="Georgia, serif">?</text>
    ${peekBadge}
    <rect x="1.2" y="1.2" width="97.6" height="137.6" rx="6.5" fill="none" stroke="#b45309" stroke-width="2"/>
  </svg>`;
}

// ---------------------------------------------------------------------------
// Action Card SVG (100 x 140)
// ---------------------------------------------------------------------------
function drawLargeToolArt(tool, cx, cy, scale = 1, broken = false) {
  const stroke = broken ? '#fecaca' : '#fef08a';
  const accent = broken ? '#ef4444' : '#f59e0b';
  let art = '';

  if (tool === 'pickaxe') {
    art = `
      <line x1="-18" y1="20" x2="10" y2="-8" stroke="#92400e" stroke-width="6" stroke-linecap="round"/>
      <line x1="-18" y1="20" x2="10" y2="-8" stroke="#d97706" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M-12 -18 C-1 -20, 14 -12, 22 4 C14 1, 7 0, 3 0 C2 -5, -4 -12, -12 -18 Z" fill="${stroke}" stroke="${accent}" stroke-width="2.2" stroke-linejoin="round"/>
    `;
  } else if (tool === 'lantern') {
    art = `
      <path d="M-8 -19 C-8 -25, 8 -25, 8 -19" fill="none" stroke="${stroke}" stroke-width="3"/>
      <rect x="-11" y="-18" width="22" height="5" rx="2" fill="${accent}"/>
      <path d="M-10 -13 L-13 13 L13 13 L10 -13 Z" fill="${broken ? '#450a0a' : '#fef08a'}" stroke="${stroke}" stroke-width="2.4"/>
      ${broken ? '<path d="M-6 -6 L4 3 M5 -7 L-4 6" stroke="#ef4444" stroke-width="2"/>' : '<ellipse cx="0" cy="1" rx="5" ry="8" fill="#f59e0b"/><ellipse cx="0" cy="2" rx="2.5" ry="4" fill="#fffbeb"/>'}
      <rect x="-14" y="13" width="28" height="6" rx="2" fill="${accent}"/>
    `;
  } else if (tool === 'cart') {
    art = `
      <path d="M-21 -7 L21 -7 L16 11 L-16 11 Z" fill="${broken ? '#7f1d1d' : '#64748b'}" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M-14 -7 L-7 -16 L4 -15 L14 -7 Z" fill="${broken ? '#52525b' : '#fbbf24'}"/>
      <circle cx="-11" cy="17" r="6" fill="#0f172a" stroke="${stroke}" stroke-width="2.4"/>
      <circle cx="11" cy="17" r="6" fill="#0f172a" stroke="${stroke}" stroke-width="2.4"/>
      <circle cx="-11" cy="17" r="2" fill="${accent}"/>
      <circle cx="11" cy="17" r="2" fill="${accent}"/>
    `;
  }

  return `<g transform="translate(${cx}, ${cy}) scale(${scale})">${art}</g>`;
}

export function renderActionCardSvg(card) {
  let theme = { bg1: '#262033', bg2: '#15121d', border: '#94a3b8', title: 'ACCIÓN', tag: '' };
  let centerArt = '';

  if (card.actionType === 'sabotage') {
    const labels = { pickaxe: 'PICO ROTO', lantern: 'LINTERNA', cart: 'VAGONETA' };
    theme = { bg1: '#3b1219', bg2: '#1a090d', border: '#ef4444', title: 'SABOTAJE', tag: labels[card.tool] };
    centerArt = `
      <circle cx="50" cy="64" r="32" fill="#7f1d1d" fill-opacity="0.45" stroke="#ef4444" stroke-width="2"/>
      ${drawLargeToolArt(card.tool, 50, 64, 0.95, true)}
      <!-- Bold red break X -->
      <line x1="25" y1="39" x2="75" y2="89" stroke="#ef4444" stroke-width="5.5" stroke-linecap="round"/>
      <line x1="75" y1="39" x2="25" y2="89" stroke="#ef4444" stroke-width="5.5" stroke-linecap="round"/>
      <line x1="25" y1="39" x2="75" y2="89" stroke="#fecaca" stroke-width="1.6" stroke-linecap="round"/>
      <line x1="75" y1="39" x2="25" y2="89" stroke="#fecaca" stroke-width="1.6" stroke-linecap="round"/>
    `;
  } else if (card.actionType === 'repair') {
    const labels = { pickaxe: 'PICO', lantern: 'LINTERNA', cart: 'VAGONETA' };
    const isDouble = card.tools.length === 2;
    theme = {
      bg1: '#0b2f26',
      bg2: '#071a16',
      border: '#10b981',
      title: isDouble ? 'REPARAR (1)' : 'REPARAR',
      tag: isDouble ? `${labels[card.tools[0]]} / ${labels[card.tools[1]]}` : labels[card.tools[0]],
    };
    if (!isDouble) {
      centerArt = `
        <circle cx="50" cy="64" r="32" fill="#065f46" fill-opacity="0.45" stroke="#10b981" stroke-width="2"/>
        ${drawLargeToolArt(card.tools[0], 50, 64, 0.95, false)}
        <circle cx="76" cy="40" r="11" fill="#10b981" stroke="#ecfdf5" stroke-width="1.5"/>
        <path d="M71 40 L74.5 43.5 L81 36.5" fill="none" stroke="#052e16" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    } else {
      centerArt = `
        <circle cx="50" cy="64" r="34" fill="#065f46" fill-opacity="0.4" stroke="#34d399" stroke-width="2"/>
        <line x1="28" y1="88" x2="72" y2="40" stroke="#34d399" stroke-width="2" stroke-dasharray="3 3"/>
        ${drawLargeToolArt(card.tools[0], 35, 50, 0.62, false)}
        ${drawLargeToolArt(card.tools[1], 65, 76, 0.62, false)}
      `;
    }
  } else if (card.actionType === 'rockfall') {
    theme = { bg1: '#3d1c0c', bg2: '#1a0c06', border: '#f97316', title: 'DERRUMBE', tag: 'DESTRUYE CAMINO' };
    centerArt = `
      <circle cx="50" cy="64" r="32" fill="#7c2d12" fill-opacity="0.45" stroke="#f97316" stroke-width="2"/>
      <!-- Falling boulders & motion streaks -->
      <line x1="34" y1="36" x2="34" y2="52" stroke="#fdba74" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
      <line x1="56" y1="32" x2="56" y2="46" stroke="#fdba74" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
      <line x1="68" y1="40" x2="68" y2="54" stroke="#fdba74" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
      <polygon points="28,60 40,48 54,54 50,70 33,72" fill="#78716c" stroke="#1c1917" stroke-width="1.8"/>
      <polygon points="48,58 64,46 76,60 68,74 52,72" fill="#57534e" stroke="#1c1917" stroke-width="1.8"/>
      <polygon points="36,74 52,66 64,78 58,90 40,88" fill="#a8a29e" stroke="#1c1917" stroke-width="1.8"/>
      <path d="M24 88 L36 82 L44 92 M76 86 L66 80 L60 91" fill="none" stroke="#fb923c" stroke-width="2" stroke-linecap="round"/>
    `;
  } else if (card.actionType === 'map') {
    theme = { bg1: '#0c293e', bg2: '#071421', border: '#38bdf8', title: 'MAPA', tag: 'ESPIAR META' };
    centerArt = `
      <circle cx="50" cy="64" r="32" fill="#0369a1" fill-opacity="0.35" stroke="#38bdf8" stroke-width="2"/>
      <!-- Parchment Map -->
      <path d="M26 46 L42 42 L58 47 L74 42 L74 82 L58 87 L42 82 L26 86 Z" fill="#fef3c7" stroke="#92400e" stroke-width="2" stroke-linejoin="round"/>
      <line x1="42" y1="42" x2="42" y2="82" stroke="#d97706" stroke-width="1" opacity="0.6"/>
      <line x1="58" y1="47" x2="58" y2="87" stroke="#d97706" stroke-width="1" opacity="0.6"/>
      <!-- Dotted trail & Red X -->
      <path d="M32 76 Q44 64, 52 68 T65 55" fill="none" stroke="#b45309" stroke-width="2" stroke-dasharray="3 2.5"/>
      <line x1="61" y1="51" x2="69" y2="59" stroke="#dc2626" stroke-width="3" stroke-linecap="round"/>
      <line x1="69" y1="51" x2="61" y2="59" stroke="#dc2626" stroke-width="3" stroke-linecap="round"/>
      <!-- Magnifying glass glint -->
      <circle cx="64" cy="56" r="10" fill="#38bdf8" fill-opacity="0.2" stroke="#0284c7" stroke-width="2.2"/>
    `;
  }

  const uid = _svgUid++;
  return `<svg viewBox="0 0 100 140" class="card-svg" aria-hidden="true">
    <defs>
      <linearGradient id="actBg_${uid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${theme.bg1}"/>
        <stop offset="100%" stop-color="${theme.bg2}"/>
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="100" height="140" rx="7" fill="url(#actBg_${uid})"/>
    <rect x="6" y="6" width="88" height="128" rx="5" fill="none" stroke="${theme.border}" stroke-width="1" opacity="0.45"/>
    <text x="50" y="22" text-anchor="middle" fill="${theme.border}" font-size="9.5" font-weight="900" letter-spacing="0.8" font-family="system-ui, sans-serif">${theme.title}</text>
    ${centerArt}
    <rect x="10" y="108" width="80" height="20" rx="6" fill="#090b10" fill-opacity="0.75" stroke="${theme.border}" stroke-width="1"/>
    <text x="50" y="121.5" text-anchor="middle" fill="#f8fafc" font-size="${theme.tag.length > 13 ? '7.3' : '8.5'}" font-weight="800" font-family="system-ui, sans-serif">${theme.tag}</text>
    <rect x="1.2" y="1.2" width="97.6" height="137.6" rx="6.5" fill="none" stroke="${theme.border}" stroke-width="2"/>
  </svg>`;
}

// ---------------------------------------------------------------------------
// Dwarf Role Card SVG (100 x 140)
// ---------------------------------------------------------------------------
export function renderRoleCardSvg(role) {
  if (!role) {
    return `<svg viewBox="0 0 100 140" class="card-svg" aria-hidden="true">
      <rect x="0" y="0" width="100" height="140" rx="8" fill="#181c28" stroke="#475569" stroke-width="2"/>
      <rect x="8" y="8" width="84" height="124" rx="5" fill="none" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.5"/>
      <circle cx="50" cy="64" r="24" fill="#0f172a" stroke="#f59e0b" stroke-width="1.8"/>
      <text x="50" y="74" text-anchor="middle" fill="#fbbf24" font-size="28" font-weight="900" font-family="Georgia, serif">?</text>
      <text x="50" y="114" text-anchor="middle" fill="#94a3b8" font-size="8.5" font-weight="700" font-family="system-ui, sans-serif">ROL SECRETO</text>
    </svg>`;
  }

  const cfg = {
    miner: {
      bg1: '#0c2742',
      bg2: '#071324',
      border: '#38bdf8',
      coat: '#1d4ed8',
      hat: '#f59e0b',
      beard: '#d97706',
      title: 'MINERO',
      sub: 'BUSCADOR DE ORO',
      lamp: true,
      sly: false,
    },
    saboteur: {
      bg1: '#3b0e18',
      bg2: '#16060b',
      border: '#ef4444',
      coat: '#3f3f46',
      hat: '#18181b',
      beard: '#52525b',
      title: 'SABOTEADOR',
      sub: 'ENANO TRAIDOR',
      lamp: false,
      sly: true,
    },
    selfish: {
      bg1: '#431407',
      bg2: '#1c0904',
      border: '#f97316',
      coat: '#dc2626', // Iconic Red Jacket (chaqueta roja)!
      hat: '#b91c1c',
      beard: '#f59e0b',
      title: 'EGOÍSTA',
      sub: 'CHAQUETA ROJA',
      lamp: true,
      sly: true,
    },
  }[role];

  const uid = _svgUid++;
  return `<svg viewBox="0 0 100 140" class="card-svg" aria-hidden="true">
    <defs>
      <linearGradient id="roleBg_${uid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${cfg.bg1}"/>
        <stop offset="100%" stop-color="${cfg.bg2}"/>
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="100" height="140" rx="8" fill="url(#roleBg_${uid})"/>
    <circle cx="50" cy="60" r="34" fill="${cfg.border}" opacity="0.14"/>

    <!-- Shoulders / Tunic / Red Jacket -->
    <path d="M18 106 C20 82, 34 76, 50 76 C66 76, 80 82, 82 106 Z" fill="${cfg.coat}" stroke="#0f172a" stroke-width="2"/>
    ${
      role === 'selfish'
        ? '<line x1="50" y1="78" x2="50" y2="106" stroke="#7f1d1d" stroke-width="2"/><circle cx="44" cy="88" r="2" fill="#fbbf24"/><circle cx="56" cy="88" r="2" fill="#fbbf24"/><circle cx="44" cy="98" r="2" fill="#fbbf24"/><circle cx="56" cy="98" r="2" fill="#fbbf24"/>'
        : ''
    }

    <!-- Dwarf Face -->
    <circle cx="50" cy="54" r="17" fill="#fed7aa" stroke="#7c2d12" stroke-width="1.4"/>

    <!-- Beard -->
    <path d="M32 56 C30 78, 42 88, 50 90 C58 88, 70 78, 68 56 C61 62, 39 62, 32 56 Z" fill="${cfg.beard}" stroke="#1c1917" stroke-width="1.4"/>
    <!-- Nose -->
    <ellipse cx="50" cy="56" rx="4.5" ry="3.5" fill="#fb923c"/>

    <!-- Eyes / Eyebrows -->
    ${
      cfg.sly
        ? `<circle cx="43" cy="50" r="2.2" fill="${role === 'saboteur' ? '#fbbf24' : '#18181b'}"/>
           <circle cx="57" cy="50" r="2.2" fill="${role === 'saboteur' ? '#fbbf24' : '#18181b'}"/>
           <line x1="38" y1="45" x2="46" y2="48" stroke="#18181b" stroke-width="2.2" stroke-linecap="round"/>
           <line x1="62" y1="45" x2="54" y2="48" stroke="#18181b" stroke-width="2.2" stroke-linecap="round"/>`
        : `<circle cx="43" cy="50" r="2.2" fill="#18181b"/>
           <circle cx="57" cy="50" r="2.2" fill="#18181b"/>
           <path d="M39 46 Q43 44 46 46" fill="none" stroke="#78350f" stroke-width="1.8" stroke-linecap="round"/>
           <path d="M54 46 Q57 44 61 46" fill="none" stroke="#78350f" stroke-width="1.8" stroke-linecap="round"/>`
    }

    <!-- Helmet / Hood -->
    <path d="M31 46 C31 28, 69 28, 69 46 Z" fill="${cfg.hat}" stroke="#0f172a" stroke-width="1.8"/>
    <rect x="28" y="43" width="44" height="5" rx="2.5" fill="${cfg.hat}" stroke="#0f172a" stroke-width="1.4"/>
    ${
      cfg.lamp
        ? '<circle cx="50" cy="36" r="5" fill="#fef08a" stroke="#b45309" stroke-width="1.5"/><circle cx="50" cy="36" r="2.2" fill="#ffffff"/>'
        : '<path d="M44 37 L50 32 L56 37" fill="none" stroke="#ef4444" stroke-width="2" stroke-linecap="round"/>'
    }

    <!-- Label Banner -->
    <rect x="8" y="106" width="84" height="26" rx="6" fill="#090b10" fill-opacity="0.86" stroke="${cfg.border}" stroke-width="1.4"/>
    <text x="50" y="118.5" text-anchor="middle" fill="${cfg.border}" font-size="10.5" font-weight="900" font-family="system-ui, sans-serif">${cfg.title}</text>
    <text x="50" y="128.5" text-anchor="middle" fill="#cbd5e1" font-size="6.8" font-weight="700" font-family="system-ui, sans-serif">${cfg.sub}</text>
    <rect x="1.2" y="1.2" width="97.6" height="137.6" rx="7.5" fill="none" stroke="${cfg.border}" stroke-width="2.2"/>
  </svg>`;
}

// ---------------------------------------------------------------------------
// Gold Nugget Card SVG (100 x 140)
// ---------------------------------------------------------------------------
function drawNuggetShape(cx, cy, s = 1) {
  return `<g transform="translate(${cx}, ${cy}) scale(${s})">
    <polygon points="0,-16 14,-8 12,10 -2,16 -15,7 -12,-10" fill="#f59e0b" stroke="#78350f" stroke-width="2"/>
    <polygon points="0,-16 10,-6 1,3 -10,-6" fill="#fef08a" opacity="0.85"/>
    <polygon points="10,-6 14,-8 12,10 1,3" fill="#d97706"/>
    <polygon points="-10,-6 1,3 -2,16 -15,7" fill="#fbbf24"/>
  </g>`;
}

export function renderGoldCardSvg(value = 1) {
  let nuggets = '';
  if (value === 1) {
    nuggets = drawNuggetShape(50, 66, 1.35);
  } else if (value === 2) {
    nuggets = drawNuggetShape(37, 56, 1.0) + drawNuggetShape(63, 76, 1.0);
  } else {
    nuggets =
      drawNuggetShape(50, 48, 0.9) +
      drawNuggetShape(34, 76, 0.9) +
      drawNuggetShape(66, 76, 0.9);
  }

  const uid = _svgUid++;
  return `<svg viewBox="0 0 100 140" class="card-svg" aria-hidden="true">
    <defs>
      <linearGradient id="goldCardBg_${uid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#3b2606"/>
        <stop offset="50%" stop-color="#241604"/>
        <stop offset="100%" stop-color="#140c02"/>
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="100" height="140" rx="8" fill="url(#goldCardBg_${uid})"/>
    <rect x="6" y="6" width="88" height="128" rx="5" fill="none" stroke="#fbbf24" stroke-width="1.2" opacity="0.5"/>
    <!-- Corner value badges -->
    <text x="16" y="26" fill="#fde68a" font-size="16" font-weight="900" font-family="system-ui, sans-serif">${value}</text>
    <text x="84" y="124" text-anchor="end" fill="#fde68a" font-size="16" font-weight="900" font-family="system-ui, sans-serif">${value}</text>
    ${nuggets}
    <text x="50" y="114" text-anchor="middle" fill="#fcd34d" font-size="9" font-weight="800" letter-spacing="0.8" font-family="system-ui, sans-serif">${value === 1 ? '1 PEPITA' : `${value} PEPITAS`}</text>
    <rect x="1.5" y="1.5" width="97" height="137" rx="7.5" fill="none" stroke="#fbbf24" stroke-width="2.4"/>
  </svg>`;
}

export function renderCardSvg(card) {
  if (!card) return '';
  if (card.kind === 'path') return renderPathCardSvg(card);
  return renderActionCardSvg(card);
}
