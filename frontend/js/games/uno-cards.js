/* =====================================================================
   Cards Games Hub — Paper Pop UNO Card Renderer
   Supports Classic (108), UNO Flip! (112), and No Mercy (168)
   Light & Dark card stock with overlap-free vector glyphs
   ===================================================================== */
(function () {
  'use strict';

  const SUITS = {
    red:    { hex: '#ef3b47', glow: 'rgba(239, 59, 71, 0.38)',  shape: 'circle',   label: 'Red',    ar: 'أحمر' },
    yellow: { hex: '#ffc412', glow: 'rgba(255, 196, 18, 0.34)', shape: 'triangle', label: 'Yellow', ar: 'أصفر' },
    green:  { hex: '#22c868', glow: 'rgba(34, 200, 104, 0.34)', shape: 'square',   label: 'Green',  ar: 'أخضر' },
    blue:   { hex: '#427bf5', glow: 'rgba(66, 123, 245, 0.36)', shape: 'diamond',  label: 'Blue',   ar: 'أزرق' },
    pink:   { hex: '#ec4899', glow: 'rgba(236, 72, 153, 0.38)', shape: 'heart',    label: 'Pink',   ar: 'وردي' },
    teal:   { hex: '#14b8a6', glow: 'rgba(20, 184, 166, 0.36)', shape: 'hex',      label: 'Teal',   ar: 'تركواز' },
    orange: { hex: '#f97316', glow: 'rgba(249, 115, 22, 0.36)', shape: 'star',     label: 'Orange', ar: 'برتقالي' },
    purple: { hex: '#a855f7', glow: 'rgba(168, 85, 247, 0.38)', shape: 'pent',     label: 'Purple', ar: 'بنفسجي' }
  };

  const FLIP_COLOR_MAP = {
    red: 'pink', yellow: 'orange', green: 'teal', blue: 'purple',
    pink: 'red', orange: 'yellow', teal: 'green', purple: 'blue'
  };

  function shapeSVG(shape, cx, cy, r, fill) {
    if (shape === 'circle') return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
    if (shape === 'triangle') return `<polygon points="${cx},${cy-r} ${cx+r*1.1},${cy+r*0.9} ${cx-r*1.1},${cy+r*0.9}" fill="${fill}"/>`;
    if (shape === 'square') { const s = r * 1.85; return `<rect x="${cx-s/2}" y="${cy-s/2}" width="${s}" height="${s}" rx="1.5" fill="${fill}"/>`; }
    if (shape === 'heart') return `<path d="M${cx},${cy+r*0.9} C${cx-r*1.4},${cy-r*0.2} ${cx-r*0.7},${cy-r*1.3} ${cx},${cy-r*0.4} C${cx+r*0.7},${cy-r*1.3} ${cx+r*1.4},${cy-r*0.2} ${cx},${cy+r*0.9}Z" fill="${fill}"/>`;
    if (shape === 'star') return `<polygon points="${cx},${cy-r*1.2} ${cx+r*0.35},${cy-r*0.35} ${cx+r*1.2},${cy-r*0.35} ${cx+r*0.5},${cy+r*0.2} ${cx+r*0.75},${cy+r*1.1} ${cx},${cy+r*0.55} ${cx-r*0.75},${cy+r*1.1} ${cx-r*0.5},${cy+r*0.2} ${cx-r*1.2},${cy-r*0.35} ${cx-r*0.35},${cy-r*0.35}" fill="${fill}"/>`;
    if (shape === 'hex' || shape === 'pent') return `<polygon points="${cx},${cy-r*1.1} ${cx+r},${cy-r*0.4} ${cx+r*0.7},${cy+r*0.95} ${cx-r*0.7},${cy+r*0.95} ${cx-r},${cy-r*0.4}" fill="${fill}"/>`;
    return `<polygon points="${cx},${cy-r*1.15} ${cx+r*1.15},${cy} ${cx},${cy+r*1.15} ${cx-r*1.15},${cy}" fill="${fill}"/>`;
  }

  function cornerGlyph(val, ink, x, y) {
    if (val === 'reverse') {
      return `<g transform="translate(${x-10},${y-9}) scale(0.84)"><path d="M2 7h14l-3.5-3.5M20 15H6l3.5 3.5" stroke="${ink}" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`;
    }
    if (val === 'skip' || val === 'skip_all') {
      return `<g transform="translate(${x},${y})"><circle r="7.5" fill="none" stroke="${ink}" stroke-width="2.5"/><line x1="-5" y1="5" x2="5" y2="-5" stroke="${ink}" stroke-width="2.5"/></g>`;
    }
    if (val === 'flip') {
      return `<g transform="translate(${x},${y})"><rect x="-7" y="-8" width="10" height="13" rx="2" fill="none" stroke="${ink}" stroke-width="2"/><rect x="-2" y="-5" width="10" height="13" rx="2" fill="${ink}" fill-opacity="0.22" stroke="${ink}" stroke-width="2"/></g>`;
    }
    if (val === 'discard_all') {
      return `<g transform="translate(${x},${y})"><rect x="-8" y="-6" width="9" height="12" rx="1.6" fill="none" stroke="${ink}" stroke-width="1.9"/><rect x="-3" y="-6" width="9" height="12" rx="1.6" fill="none" stroke="${ink}" stroke-width="1.9"/><rect x="2" y="-6" width="9" height="12" rx="1.6" fill="none" stroke="${ink}" stroke-width="1.9"/></g>`;
    }
    const fs = String(val).length >= 3 ? 13 : String(val).length === 2 ? 16 : 20;
    return `<text x="${x}" y="${y+7}" text-anchor="middle" font-family="Inter,Arial Black,sans-serif" font-weight="900" font-size="${fs}" fill="${ink}" letter-spacing="-0.6">${val}</text>`;
  }

  function centerGlyph(val, ink, bg, isDarkSide) {
    if (val === 'reverse') {
      return `<g transform="translate(50,72) scale(1.05)"><path d="M-24 -8 C-10 -24 12 -20 20 -10 L26 -16 L28 -2 L10 -1 L15 -6 C7 -14 -9 -14 -20 -1 Z" fill="${ink}"/><path d="M24 8 C10 24 -12 20 -20 10 L-26 16 L-28 2 L-10 1 L-15 6 C-7 14 9 14 20 1 Z" fill="${ink}"/></g>`;
    }
    if (val === 'skip') {
      return `<g transform="translate(50,72)"><circle r="24" fill="none" stroke="${ink}" stroke-width="8.5"/><line x1="-16" y1="16" x2="16" y2="-16" stroke="${ink}" stroke-width="8.5" stroke-linecap="round"/></g>`;
    }
    if (val === 'skip_all') {
      return `<g transform="translate(50,70)"><circle r="26" fill="none" stroke="${ink}" stroke-width="3.2" stroke-dasharray="6 4" opacity="0.55"/><circle r="17" fill="none" stroke="${ink}" stroke-width="6.5"/><line x1="-11" y1="11" x2="11" y2="-11" stroke="${ink}" stroke-width="6.5" stroke-linecap="round"/><rect x="-18" y="30" width="36" height="14" rx="7" fill="${ink}"/><text x="0" y="40.5" text-anchor="middle" font-family="Inter,sans-serif" font-weight="900" font-size="9.5" fill="${bg}" letter-spacing="0.8">ALL</text></g>`;
    }
    if (val === 'flip') {
      return `<g transform="translate(50,72)"><rect x="-24" y="-18" width="28" height="40" rx="5" transform="rotate(-10 -10 2)" fill="none" stroke="${ink}" stroke-width="4.5"/><rect x="-4" y="-22" width="28" height="40" rx="5" transform="rotate(8 10 -2)" fill="${ink}" fill-opacity="0.16" stroke="#ec4899" stroke-width="4.5"/><path d="M-12,-4 Q0,-16 14,-4" fill="none" stroke="#ec4899" stroke-width="3.8" stroke-linecap="round"/><polygon points="18,-2 11,-8 10,0" fill="#ec4899"/><path d="M12,10 Q0,22 -14,10" fill="none" stroke="${ink}" stroke-width="3.8" stroke-linecap="round"/><polygon points="-18,8 -11,14 -10,6" fill="${ink}"/></g>`;
    }
    if (val === 'discard_all') {
      return `<g transform="translate(50,68)"><rect x="-22" y="-16" width="24" height="34" rx="4" transform="rotate(-16 -10 1)" fill="none" stroke="${ink}" stroke-width="4"/><rect x="-12" y="-18" width="24" height="34" rx="4" fill="${bg}" stroke="${ink}" stroke-width="4"/><rect x="-2" y="-16" width="24" height="34" rx="4" transform="rotate(16 10 1)" fill="${ink}" fill-opacity="0.18" stroke="${ink}" stroke-width="4"/><path d="M0,12 L0,28 M-7,21 L0,29 L7,21" fill="none" stroke="#ef3b47" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>`;
    }
    if (val === 'wild') {
      const cols = isDarkSide ? ['#ec4899','#14b8a6','#f97316','#a855f7'] : ['#ef3b47','#ffc412','#22c868','#427bf5'];
      return `<g transform="translate(50,72)"><path d="M-3,-3 L-18,-3 A15,15 0 1,1 -3,-18 Z" fill="${cols[0]}"/><path d="M3,-3 L3,-18 A15,15 0 1,1 18,-3 Z" fill="${cols[1]}"/><path d="M-3,3 L-3,18 A15,15 0 1,1 -18,3 Z" fill="${cols[2]}"/><path d="M3,3 L18,3 A15,15 0 1,1 3,18 Z" fill="${cols[3]}"/></g>`;
    }
    if (val === 'wild_color') {
      return `<g transform="translate(50,62) scale(0.84)"><path d="M-3,-3 L-18,-3 A15,15 0 1,1 -3,-18 Z" fill="#ec4899"/><path d="M3,-3 L3,-18 A15,15 0 1,1 18,-3 Z" fill="#14b8a6"/><path d="M-3,3 L-3,18 A15,15 0 1,1 -18,3 Z" fill="#f97316"/><path d="M3,3 L18,3 A15,15 0 1,1 3,18 Z" fill="#a855f7"/></g><g transform="translate(50,104)"><rect x="-26" y="-11" width="52" height="20" rx="10" fill="${ink}"/><text x="0" y="3" text-anchor="middle" font-family="Inter,sans-serif" font-weight="900" font-size="10.5" fill="${bg}" letter-spacing="0.4">+COLOR</text></g>`;
    }
    if (val === 'rev+4') {
      return `<g transform="translate(50,52) scale(0.76)"><path d="M-24 -8 C-10 -24 12 -20 20 -10 L26 -16 L28 -2 L10 -1 L15 -6 C7 -14 -9 -14 -20 -1 Z" fill="${ink}"/><path d="M24 8 C10 24 -12 20 -20 10 L-26 16 L-28 2 L-10 1 L-15 6 C-7 14 9 14 20 1 Z" fill="${ink}"/></g><text x="50" y="106" text-anchor="middle" font-family="Inter,Arial Black,sans-serif" font-weight="900" font-size="31" fill="${ink}" letter-spacing="-1.5">+4</text>`;
    }
    if (['+1','+2','+4','+5','+6','+10'].includes(val)) {
      const fs = val === '+10' ? 32 : (val === '+6' || val === '+5' ? 39 : 44);
      return `<text x="50" y="${val === '+10' ? 84 : 88}" text-anchor="middle" font-family="Inter,Arial Black,sans-serif" font-weight="900" font-size="${fs}" fill="${ink}" letter-spacing="-2">${val}</text>`;
    }
    return `<text x="50" y="96" text-anchor="middle" font-family="Inter,Arial Black,sans-serif" font-weight="900" font-size="68" fill="${ink}" letter-spacing="-2">${val}</text>`;
  }

  function renderCardSVG(card, theme = 'dark', flipSide = 'light') {
    const isDark = theme === 'dark';
    const bg = isDark ? '#141925' : '#faf6ec';
    const ink = isDark ? '#f6f2e9' : '#111318';
    const frame = card.mercyAccent ? '#ef3b47' : (isDark ? '#2f384e' : '#111318');
    const isDarkSide = Boolean(card.darkSide || flipSide === 'dark');
    const cid = `uc_${Math.random().toString(36).slice(2, 8)}`;

    if (card.color === 'wild') {
      const cols = isDarkSide ? ['#ec4899','#14b8a6','#f97316','#a855f7'] : ['#22c868','#ffc412','#427bf5','#ef3b47'];
      return `<svg viewBox="0 0 100 144" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="${cid}"><rect x="3" y="3" width="94" height="138" rx="10"/></clipPath></defs><rect x="0" y="0" width="100" height="144" rx="12" fill="${frame}"/><g clip-path="url(#${cid})"><rect x="3" y="3" width="94" height="138" fill="${bg}"/><polygon points="0,0 50,0 30,24 0,36" fill="${cols[0]}"/><polygon points="50,0 100,0 100,36 70,24" fill="${cols[1]}"/><polygon points="0,108 30,120 50,144 0,144" fill="${cols[2]}"/><polygon points="70,120 100,108 100,144 50,144" fill="${cols[3]}"/>${centerGlyph(card.value, ink, bg, isDarkSide)}</g><rect x="2.5" y="2.5" width="95" height="139" rx="10" fill="none" stroke="${frame}" stroke-width="${isDark ? 2.4 : 3.6}"/></svg>`;
    }
    const suit = SUITS[card.color] || SUITS.red;
    return `<svg viewBox="0 0 100 144" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="${cid}"><rect x="3" y="3" width="94" height="138" rx="10"/></clipPath></defs><rect x="0" y="0" width="100" height="144" rx="12" fill="${frame}"/><g clip-path="url(#${cid})"><rect x="3" y="3" width="94" height="138" fill="${bg}"/><polygon points="34,0 100,0 100,44 74,23 30,24 21,35" fill="${suit.hex}"/><polygon points="66,144 0,144 0,100 26,121 70,120 79,109" fill="${suit.hex}"/>${cornerGlyph(card.value, ink, 17, 20)}${shapeSVG(suit.shape, 17, 36, 5.2, suit.hex)}<g transform="rotate(180 50 72)">${cornerGlyph(card.value, ink, 17, 20)}${shapeSVG(suit.shape, 17, 36, 5.2, suit.hex)}</g>${centerGlyph(card.value, ink, bg, isDarkSide)}</g><rect x="2.5" y="2.5" width="95" height="139" rx="10" fill="none" stroke="${frame}" stroke-width="${isDark ? 2.4 : 3.6}"/></svg>`;
  }

  function renderBackSVG(theme = 'dark', flipSide = 'light', mode = 'classic') {
    const isDark = theme === 'dark';
    const pal = flipSide === 'dark'
      ? ['#ec4899','#14b8a6','#f97316','#a855f7','#18102a']
      : (isDark ? ['#ef3b47','#ffc412','#22c868','#427bf5','#1e2536'] : ['#ef3b47','#ffc412','#22c868','#427bf5','#faf6ec']);
    const frame = mode === 'mercy' ? '#ef3b47' : (isDark ? '#3a455e' : '#111318');
    const cid = `ub_${Math.random().toString(36).slice(2, 8)}`;
    let tiles = '';
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) tiles += `<rect x="${c*20}" y="${r*20.6}" width="20.2" height="20.8" fill="${pal[(r*3 + c*2) % pal.length]}"/>`;
    return `<svg viewBox="0 0 100 144" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="${cid}"><rect x="3" y="3" width="94" height="138" rx="10"/></clipPath></defs><rect x="0" y="0" width="100" height="144" rx="12" fill="${frame}"/><g clip-path="url(#${cid})">${tiles}<polygon points="50,42 74,72 50,102 26,72" fill="${isDark ? '#141925' : '#faf6ec'}" stroke="${frame}" stroke-width="3"/><polygon points="50,51 64,72 50,93 36,72" fill="${pal[0]}"/></g><rect x="2.5" y="2.5" width="95" height="139" rx="10" fill="none" stroke="${frame}" stroke-width="${isDark ? 2.4 : 3.6}"/></svg>`;
  }

  window.UnoCards = { SUITS, FLIP_COLOR_MAP, renderCardSVG, renderBackSVG };
})();
