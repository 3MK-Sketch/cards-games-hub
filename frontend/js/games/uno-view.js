/* =====================================================================
   Cards Games Hub — UNO View Module (Classic · Flip · No Mercy)
   Bilingual EN/AR, 10-player lobby, stacking discard pile, FX overlays,
   and language-aware drag-or-click sidebar drawer (LEFT in EN, RIGHT in AR).
   ===================================================================== */
(function () {
  'use strict';

  const I18N = {
    en: {
      sidebar: 'Sidebar',
      controls: 'UNO Controls',
      activeColor: 'Active Color',
      direction: 'Direction',
      cw: '↻ CW',
      ccw: '↺ CCW',
      side: 'Side',
      light: 'LIGHT',
      dark: 'DARK',
      stackDepth: 'Stack Depth',
      drawPile: 'Draw Pile',
      callUno: 'Call UNO!',
      chooseColor: 'Choose Next Color'
    },
    ar: {
      sidebar: 'القائمة',
      controls: 'إعدادات أونو',
      activeColor: 'اللون النشط',
      direction: 'الاتجاه',
      cw: '↻ مع العقارب',
      ccw: '↺ عكس العقارب',
      side: 'الوجه',
      light: 'فاتح',
      dark: 'داكن',
      stackDepth: 'عمق الكومة',
      drawPile: 'كومة السحب',
      callUno: 'قل أونو!',
      chooseColor: 'اختر اللون التالي'
    }
  };

  function getLang(ctx) {
    return (ctx && ctx.lang === 'ar') || document.documentElement.dir === 'rtl' ? 'ar' : 'en';
  }

  function bindDrawer(drawer, grip, backdrop, closeBtn, toggleBtn) {
    let open = false, dragging = false, startX = 0, width = 330, startOff = 0, moved = 0;
    const isRTL = () => document.documentElement.dir === 'rtl';

    function setOpen(next) {
      open = next;
      drawer.classList.remove('dragging');
      grip.classList.remove('dragging');
      drawer.style.transform = '';
      grip.style.right = '';
      grip.style.left = '';
      drawer.classList.toggle('open', open);
      grip.classList.toggle('open', open);
      backdrop.classList.toggle('open', open);
      const arrow = grip.querySelector('.uno-grip-arrow');
      if (arrow) arrow.textContent = isRTL() ? (open ? '›' : '‹') : (open ? '‹' : '›');
    }

    if (toggleBtn) toggleBtn.addEventListener('click', () => setOpen(!open));
    if (closeBtn) closeBtn.addEventListener('click', () => setOpen(false));
    backdrop.addEventListener('click', () => setOpen(false));
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) setOpen(false); });

    grip.addEventListener('pointerdown', (e) => {
      dragging = true; moved = 0; startX = e.clientX;
      width = drawer.getBoundingClientRect().width || 330;
      startOff = open ? 0 : width;
      drawer.classList.add('dragging'); grip.classList.add('dragging');
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      moved = Math.max(moved, Math.abs(dx));
      const delta = isRTL() ? dx : -dx;
      const off = Math.max(0, Math.min(width, startOff + delta));
      drawer.style.transform = isRTL() ? `translateX(${off}px)` : `translateX(${-off}px)`;
      const vis = width - off;
      if (isRTL()) { grip.style.right = `${vis}px`; grip.style.left = 'auto'; }
      else { grip.style.left = `${vis}px`; grip.style.right = 'auto'; }
    });
    const finish = () => {
      if (!dragging) return;
      dragging = false;
      if (moved < 8) { setOpen(!open); return; }
      const m = drawer.style.transform.match(/translateX\((-?[\d.]+)px\)/);
      const cur = m ? Math.abs(parseFloat(m[1])) : (open ? 0 : width);
      setOpen(cur < width * 0.65);
    };
    grip.addEventListener('pointerup', finish);
    grip.addEventListener('pointercancel', finish);
    return { setOpen };
  }

  function jitter() {
    return {
      x: Math.round((Math.random() - 0.5) * 14),
      y: Math.round((Math.random() - 0.5) * 10),
      rot: Math.round((Math.random() - 0.5) * 26)
    };
  }

  function renderUnoView(container, ctx) {
    const lang = getLang(ctx);
    const t = I18N[lang];
    const state = ctx.game?.public_state || { mode: 'classic', flip_side: 'light', active_color: 'red', direction: 1, stack: [], draw_count: 68 };
    const myHand = ctx.secret?.hand || [];
    const theme = state.card_theme || 'dark';
    const mode = state.mode || 'classic';
    const flipSide = state.flip_side || 'light';

    const vis = (state.stack || []).slice(-10);
    const suit = window.UnoCards.SUITS[state.active_color] || window.UnoCards.SUITS.red;
    const suitLabel = lang === 'ar' ? (suit.ar || suit.label) : suit.label;
    const sideLabel = flipSide === 'dark' ? t.dark : t.light;

    container.innerHTML = `
      <div class="uno-shell" style="--uno-active-color:${suit.hex};--uno-active-glow:${suit.glow};">
        <div class="uno-arena ${flipSide === 'dark' ? 'flip-dark' : ''} ${mode === 'mercy' ? 'mode-mercy' : ''}" id="unoArena">
          <div class="uno-fx-overlay" id="unoFxOverlay">
            <div class="uno-fx-badge"><div id="unoFxIcon" style="font-size:42px;">⊘</div><div id="unoFxTitle" style="font-size:24px;font-weight:900;"></div></div>
          </div>
          <div class="uno-table-surface"></div>
          <div class="uno-center">
            <div id="unoDrawPile" style="cursor:pointer;"><div class="pp-card lg">${window.UnoCards.renderBackSVG(theme, flipSide, mode)}</div></div>
            <div class="uno-discard-stack">
              <div class="uno-stack-ring"></div>
              ${vis.map((c, i) => `
                <div class="uno-stacked-card ${i === vis.length - 1 ? 'just-played' : ''}" style="--tx:${c.x||0}px;--ty:${c.y||0}px;--rot:${c.rot||0}deg;transform:translate(${c.x||0}px,${c.y||0}px) rotate(${c.rot||0}deg);z-index:${i+1};">
                  <div class="pp-card lg">${window.UnoCards.renderCardSVG(c, theme, flipSide)}</div>
                </div>`).join('')}
            </div>
          </div>
          <div style="margin-top:auto;z-index:10;">
            <div class="uno-hand-row" id="unoHandRow">
              ${myHand.map((c, i) => `<div class="uno-hand-card" data-idx="${i}"><div class="pp-card">${window.UnoCards.renderCardSVG(c, theme, flipSide)}</div></div>`).join('')}
            </div>
          </div>
        </div>
        <div class="uno-drawer-backdrop" id="unoDrawerBackdrop"></div>
        <button type="button" class="uno-drawer-grip" id="unoDrawerGrip" aria-label="${t.sidebar}"><span class="uno-grip-arrow">${lang === 'ar' ? '‹' : '›'}</span></button>
        <aside class="uno-drawer" id="unoDrawer">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-bottom:1px solid rgba(148,163,184,.16);">
            <strong>${t.controls} · ${mode.toUpperCase()}</strong>
            <button type="button" id="unoDrawerClose">✕</button>
          </div>
          <div style="padding:14px;display:flex;flex-direction:column;gap:10px;">
            <div>${t.activeColor}: <strong>${suitLabel}</strong></div>
            <div>${t.direction}: <strong>${state.direction === 1 ? t.cw : t.ccw}</strong></div>
            <div>${t.side}: <strong>${sideLabel}</strong></div>
            <div>${t.stackDepth}: <strong>${(state.stack || []).length}</strong></div>
            <div>${t.drawPile}: <strong>${state.draw_count ?? 0}</strong></div>
            <button type="button" id="unoCallBtn" style="padding:10px;border-radius:10px;background:#ef3b47;color:#fff;font-weight:800;border:none;cursor:pointer;">${t.callUno}</button>
          </div>
        </aside>
      </div>`;

    bindDrawer(
      container.querySelector('#unoDrawer'),
      container.querySelector('#unoDrawerGrip'),
      container.querySelector('#unoDrawerBackdrop'),
      container.querySelector('#unoDrawerClose'),
      ctx.sidebarToggleBtn || null
    );

    const drawBtn = container.querySelector('#unoDrawPile');
    if (drawBtn && ctx.onDraw) drawBtn.addEventListener('click', () => ctx.onDraw());

    const unoBtn = container.querySelector('#unoCallBtn');
    if (unoBtn && ctx.onCallUno) unoBtn.addEventListener('click', () => ctx.onCallUno());

    container.querySelectorAll('.uno-hand-card').forEach((el) => {
      el.addEventListener('click', () => {
        if (ctx.onPlayCard) ctx.onPlayCard(Number(el.dataset.idx), jitter());
      });
    });
  }

  window.UnoView = { renderUnoView, jitter, I18N };
})();
