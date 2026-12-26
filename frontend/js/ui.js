(function () {
  'use strict';

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, type = 'info', duration = 3200) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast toast--${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, duration);
  }

  let releaseViewport;
  function closeModal() {
    releaseViewport?.();
    const root = document.getElementById('modalRoot');
    if (root) root.innerHTML = '';
  }

  function openModal({ title, bodyHtml, onMount }) {
    const root = document.getElementById('modalRoot');
    if (!root) return;

    releaseViewport?.();
    root.innerHTML = `
      <div class="modal-overlay" id="activeModalOverlay">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal__head">
            <h3 class="modal__title">${escapeHtml(title)}</h3>
            <button type="button" class="modal__close" id="modalCloseBtn" aria-label="Close">×</button>
          </div>
          <div class="modal__body">${bodyHtml}</div>
        </div>
      </div>
    `;

    const overlay = document.getElementById('activeModalOverlay');
    const viewport=window.visualViewport;
    const fit=()=>{
      overlay.style.height=(viewport?.height || innerHeight)+'px';
      overlay.style.top=(viewport?.offsetTop || 0)+'px';
    };
    fit();
    document.documentElement.classList.add('dialog-open');
    viewport?.addEventListener('resize',fit);
    viewport?.addEventListener('scroll',fit);
    window.addEventListener('resize',fit);
    releaseViewport=()=>{
      viewport?.removeEventListener('resize',fit);
      viewport?.removeEventListener('scroll',fit);
      window.removeEventListener('resize',fit);
      document.documentElement.classList.remove('dialog-open');
      releaseViewport=null;
    };
    const closeBtn = document.getElementById('modalCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (overlay) {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal();
      });
    }
    if (typeof onMount === 'function') onMount(root.querySelector('.modal'));
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      const input = document.createElement('textarea');
      input.value = text;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      const ok = document.execCommand('copy');
      input.remove();
      return ok;
    } catch {
      return false;
    }
  }

  // Lightweight Web Audio API cues (no external files required)
  let audioCtx = null;
  function playTone(kind) {
    if (!window.HubState?.state?.soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (kind === 'correct') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(760, now + 0.12);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.24);
      } else if (kind === 'wrong') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.exponentialRampToValueAtTime(170, now + 0.18);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
      } else if (kind === 'clue') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(600, now);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.start(now);
        osc.stop(now + 0.16);
      } else if (kind === 'assassin') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(65, now + 0.45);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.start(now);
        osc.stop(now + 0.5);
      }
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  window.HubUI = {
    escapeHtml,
    toast,
    openModal,
    closeModal,
    copyText,
    playTone,
  };
})();
