(function () {
  'use strict';

  const AVATAR_EMOJIS = ['🃏', '♠️', '♦️', '👑', '🦊', '🦁', '🦅', '🐺', '🎯', '⚡', '🔥', '🧠'];
  const AVATAR_COLORS = ['#f59e0b', '#e11d48', '#2563eb', '#10b981', '#7c3aed', '#0891b2', '#ea580c', '#db2777'];
  const ACHIEVEMENT_META = {
    first_win: { en: '🏆 First Win', ar: '🏆 أول فوز' },
    veteran_10: { en: '🎖️ 10 Matches', ar: '🎖️ 10 مباريات' },
    streak_3: { en: '🔥 3-Win Streak', ar: '🔥 سلسلة 3 انتصارات' },
    champion_25: { en: '👑 25 Wins', ar: '👑 25 فوزاً' },
  };

  function openAuthModal(defaultTab = 'login') {
    const t = window.HubI18n.t;
    const esc = window.HubUI.escapeHtml;
    const socket = window.HubSocket;

    let tab = defaultTab;
    function renderBody() {
      const isReg = tab === 'register';
      return `
        <div class="auth-tabs">
          <button type="button" data-atab="login" class="${!isReg ? 'is-active' : ''}">${esc(t('login'))}</button>
          <button type="button" data-atab="register" class="${isReg ? 'is-active' : ''}">${esc(t('register'))}</button>
        </div>
        <form id="authForm">
          ${
            isReg
              ? `
                <div class="field">
                  <label>${esc(t('usernameLabel'))}</label>
                  <input type="text" class="input" id="authUsername" maxlength="20" placeholder="e.g. shadow_ace" required pattern="[A-Za-z0-9_]{3,20}" />
                  <small style="color:var(--text-dim);font-size:11.5px;">${esc(t('usernameHint'))}</small>
                </div>
              `
              : ''
          }
          <div class="field">
            <label>${esc(t('emailLabel'))}</label>
            <input type="email" class="input" id="authEmail" placeholder="you@example.com" required />
          </div>
          <div class="field">
            <label>${esc(t('passwordAuthLabel'))}</label>
            <input type="password" class="input" id="authPassword" minlength="6" placeholder="••••••" required />
          </div>
          <div class="modal__actions" style="justify-content:space-between;flex-wrap:wrap;">
            <button type="button" class="btn btn--ghost btn--sm" id="authGuestBtn">${esc(t('continueAsGuest'))}</button>
            <button type="submit" class="btn btn--primary">${esc(isReg ? t('register') : t('login'))}</button>
          </div>
        </form>
      `;
    }

    window.HubUI.openModal({
      title: tab === 'register' ? t('register') : t('signIn'),
      bodyHtml: renderBody(),
      onMount(modalEl) {
        function bind() {
          modalEl.querySelectorAll('[data-atab]').forEach((btn) => {
            btn.addEventListener('click', () => {
              tab = btn.getAttribute('data-atab');
              modalEl.querySelector('.modal__title').textContent = tab === 'register' ? t('register') : t('signIn');
              modalEl.querySelector('.modal__body').innerHTML = renderBody();
              bind();
            });
          });
          modalEl.querySelector('#authGuestBtn')?.addEventListener('click', () => {
            window.HubUI.closeModal();
          });
          modalEl.querySelector('#authForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = modalEl.querySelector('#authEmail')?.value || '';
            const password = modalEl.querySelector('#authPassword')?.value || '';
            if (tab === 'register') {
              const username = modalEl.querySelector('#authUsername')?.value || '';
              const res = await socket.request('auth:register', {
                email,
                password,
                username,
                displayName: username,
              });
              if (!res.ok) return window.HubUI.toast(res.error, 'error');
              window.HubUI.closeModal();
              window.HubUI.toast(res.needsConfirmation ? t('registerSuccess') : t('authSuccess'), 'success', 4500);
            } else {
              const res = await socket.request('auth:login', { email, password });
              if (!res.ok) return window.HubUI.toast(res.error, 'error');
              window.HubUI.closeModal();
              window.HubUI.toast(t('authSuccess'), 'success');
            }
          });
        }
        bind();
      },
    });
  }

  function openProfileModal(onSaved) {
    const t = window.HubI18n.t;
    const lang = window.HubI18n.getLang();
    const esc = window.HubUI.escapeHtml;
    const { state, setPlayerName } = window.HubState;
    const prof = state.profile || {};
    const statsList = Array.isArray(prof.stats) ? prof.stats : [];
    const cnStats = statsList.find((s) => s.gameId === 'codenames') || {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      bestStreak: 0,
      achievements: [],
    };
    const isGuest = !prof.username || prof.isGuest;
    const xp = Number(cnStats.gamesPlayed || 0) * 100 + Number(cnStats.wins || 0) * 150;
    const level = Math.floor(Math.sqrt(xp / 250)) + 1;
    const levelStart = Math.pow(level - 1, 2) * 250;
    const nextLevel = Math.pow(level, 2) * 250;
    const levelProgress = Math.max(0, Math.min(100, ((xp - levelStart) / Math.max(1, nextLevel - levelStart)) * 100));
    const winRate = cnStats.gamesPlayed ? Math.round((cnStats.wins / cnStats.gamesPlayed) * 100) : 0;
    let selectedEmoji = prof.avatarEmoji || '🃏';
    let selectedColor = prof.avatarColor || '#f59e0b';

    const achHtml = (cnStats.achievements || [])
      .map((a) => `<span class="badge badge--gold">${esc((ACHIEVEMENT_META[a] && ACHIEVEMENT_META[a][lang]) || a)}</span>`)
      .join(' ');

    window.HubUI.openModal({
      title: t('profileTitle'),
      bodyHtml: `
        <div class="profile-hero">
          <div class="avatar avatar--lg" id="profPreviewAvatar" style="background:${esc(selectedColor)};">${esc(selectedEmoji)}</div>
          <div style="min-width:0;flex:1;">
            <div style="font-size:17px;font-weight:800;">${esc(prof.displayName || state.playerName)}</div>
            <div style="font-size:12.5px;color:var(--text-muted);">${prof.username ? '@' + esc(prof.username) : esc(t('continueAsGuest'))}</div>
            ${prof.playerCode ? `<div class="profile-code">🆔 ${esc(prof.playerCode)}</div>` : ''}
          </div>
        </div>

        <div class="profile-progression"><div class="profile-progression__top"><div><span>PLAYER PROGRESSION</span><strong>Level ${level}</strong></div><b>${xp.toLocaleString()} XP</b></div><div class="profile-xp-track"><i style="width:${levelProgress.toFixed(1)}%"></i></div><div class="profile-progression__foot"><span>${Math.round(levelProgress)}% to Level ${level + 1}</span><span>${winRate}% win rate</span></div></div>

        <div class="stats-grid">
          <div class="stat-box"><div class="stat-box__value">${cnStats.gamesPlayed}</div><div class="stat-box__label">${esc(t('gamesPlayedLabel'))}</div></div>
          <div class="stat-box"><div class="stat-box__value" style="color:var(--accent-emerald);">${cnStats.wins}</div><div class="stat-box__label">${esc(t('winsLabel'))}</div></div>
          <div class="stat-box"><div class="stat-box__value" style="color:var(--team-red);">${cnStats.losses}</div><div class="stat-box__label">${esc(t('lossesLabel'))}</div></div>
          <div class="stat-box"><div class="stat-box__value" style="color:var(--accent-gold-light);">${cnStats.bestStreak}</div><div class="stat-box__label">${esc(t('streakLabel'))}</div></div>
        </div>

        ${achHtml ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;">${achHtml}</div>` : ''}

        <form id="profEditForm">
          <div class="field">
            <label>${esc(t('playerNameLabel'))}</label>
            <input type="text" class="input" id="profDisplayName" maxlength="24" value="${esc(prof.displayName || state.playerName)}" required />
          </div>
          ${
            !isGuest
              ? `<div class="field"><label>${esc(t('usernameLabel'))}</label><input type="text" class="input" id="profUsername" maxlength="20" value="${esc(prof.username || '')}" pattern="[A-Za-z0-9_]{3,20}" /></div>`
              : ''
          }
          <div class="field">
            <label>${esc(t('avatarLabel'))}</label>
            <div class="picker-row" id="emojiPicker">
              ${AVATAR_EMOJIS.map((em) => `<button type="button" class="emoji-btn ${em === selectedEmoji ? 'is-active' : ''}" data-emoji="${em}">${em}</button>`).join('')}
            </div>
          </div>
          <div class="field">
            <label>${esc(t('colorLabel'))}</label>
            <div class="picker-row" id="colorPicker">
              ${AVATAR_COLORS.map((c) => `<button type="button" class="color-btn ${c === selectedColor ? 'is-active' : ''}" data-color="${c}" style="background:${c};"></button>`).join('')}
            </div>
          </div>
          <div class="modal__actions" style="justify-content:space-between;flex-wrap:wrap;">
            ${
              isGuest
                ? `<button type="button" class="btn btn--secondary btn--sm" id="profOpenAuthBtn">${esc(t('register'))} / ${esc(t('login'))}</button>`
                : `<button type="button" class="btn btn--danger btn--sm" id="profLogoutBtn">${esc(t('logout'))}</button>`
            }
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn--ghost" id="profCancelBtn">${esc(t('cancel'))}</button>
              <button type="submit" class="btn btn--primary">${esc(t('save'))}</button>
            </div>
          </div>
        </form>
      `,
      onMount(modalEl) {
        const preview = modalEl.querySelector('#profPreviewAvatar');
        modalEl.querySelectorAll('[data-emoji]').forEach((b) => {
          b.addEventListener('click', () => {
            selectedEmoji = b.getAttribute('data-emoji');
            preview.textContent = selectedEmoji;
            modalEl.querySelectorAll('[data-emoji]').forEach((x) => x.classList.toggle('is-active', x === b));
          });
        });
        modalEl.querySelectorAll('[data-color]').forEach((b) => {
          b.addEventListener('click', () => {
            selectedColor = b.getAttribute('data-color');
            preview.style.background = selectedColor;
            modalEl.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('is-active', x === b));
          });
        });
        modalEl.querySelector('#profCancelBtn')?.addEventListener('click', window.HubUI.closeModal);
        modalEl.querySelector('#profOpenAuthBtn')?.addEventListener('click', () => openAuthModal('register'));
        modalEl.querySelector('#profLogoutBtn')?.addEventListener('click', async () => {
          await window.HubSocket.request('auth:logout');
          window.HubUI.closeModal();
          window.HubUI.toast(t('loggedOutMsg'), 'info');
          if (typeof onSaved === 'function') onSaved();
        });
        modalEl.querySelector('#profEditForm')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const displayName = modalEl.querySelector('#profDisplayName')?.value || state.playerName;
          const usernameEl = modalEl.querySelector('#profUsername');
          const username = usernameEl ? usernameEl.value : undefined;
          setPlayerName(displayName);
          if (window.HubSocket.isConnected()) {
            const res = await window.HubSocket.request('profile:update', {
              displayName,
              username,
              avatarEmoji: selectedEmoji,
              avatarColor: selectedColor,
            });
            if (!res.ok) return window.HubUI.toast(res.error, 'error');
          }
          window.HubUI.closeModal();
          window.HubUI.toast(t('save'), 'success');
          if (typeof onSaved === 'function') onSaved();
        });
      },
    });
  }

  function renderFriendsView() {
    const t = window.HubI18n.t;
    const esc = window.HubUI.escapeHtml;
    const { state } = window.HubState;
    const prof = state.profile;
    const isGuest = !prof || !prof.username || prof.isGuest;
    const activeRoom = state.currentRoom;

    const guestCallout = isGuest
      ? `
        <div class="surface" style="margin-bottom:18px;border-color:var(--border-accent);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
          <div style="color:var(--text-secondary);font-size:14px;">🔐 ${esc(t('guestBanner'))}</div>
          <button class="btn btn--primary btn--sm" id="friendsAuthBtn">${esc(t('register'))} / ${esc(t('login'))}</button>
        </div>
      `
      : '';

    const invitesHtml = (state.invites || [])
      .map(
        (inv) => `
        <div class="invite-banner">
          <div>
            <strong>🎮 ${esc(inv.fromName)}</strong> ${esc(t('invitedYou'))} <strong style="color:var(--accent-gold-light);letter-spacing:0.1em;">${esc(inv.roomCode)}</strong>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn--primary btn--sm" data-join-invite="${esc(inv.roomCode)}" data-invite-id="${esc(inv.inviteId)}">${esc(t('joinInvite'))}</button>
            <button class="btn btn--ghost btn--sm" data-dismiss-invite="${esc(inv.inviteId)}">${esc(t('dismiss'))}</button>
          </div>
        </div>
      `
      )
      .join('');

    const searchHtml =
      state.searchResults === null
        ? ''
        : state.searchResults.length === 0
          ? `<div style="color:var(--text-muted);font-size:13.5px;padding:10px 0;">${esc(t('noSearchResults'))}</div>`
          : state.searchResults
              .map(
                (p) => `
                <div class="friend-row">
                  <div class="avatar avatar--sm" style="background:${esc(p.avatarColor)};">${esc(p.avatarEmoji || '🃏')}</div>
                  <div class="friend-row__meta">
                    <div class="friend-row__name">${esc(p.displayName)} <span style="font-size:12px;color:var(--text-muted);font-weight:500;">@${esc(p.username)}</span></div>
                    <div class="friend-row__sub">${esc(p.playerCode || '')}</div>
                  </div>
                  <div class="friend-row__actions">
                    ${
                      p.relationship === 'none'
                        ? `<button class="btn btn--primary btn--sm" data-add-friend="${esc(p.id)}">➕ ${esc(t('addFriend'))}</button>`
                        : `<span class="badge badge--soon">${esc(p.relationship === 'friend' ? t('yourFriends') : t('requestSent'))}</span>`
                    }
                  </div>
                </div>
              `
              )
              .join('');

    const friendsHtml = (state.friends || []).length
      ? state.friends
          .map((f) => {
            const isOnline = f.status && f.status !== 'offline';
            const statusText =
              f.status === 'in_game'
                ? t('inGameStatus')
                : f.status === 'in_lobby'
                  ? t('inLobbyStatus')
                  : isOnline
                    ? t('online')
                    : t('offline');
            return `
              <div class="friend-row">
                <div class="avatar" style="background:${esc(f.avatarColor)};">${esc(f.avatarEmoji || '🃏')}</div>
                <div class="friend-row__meta">
                  <div class="friend-row__name">
                    <span>${esc(f.displayName)}</span>
                    <span style="font-size:12px;color:var(--text-muted);font-weight:500;">@${esc(f.username || '')}</span>
                  </div>
                  <div class="friend-row__sub">
                    <span class="status-dot ${isOnline ? 'online' : 'offline'}"></span>
                    <span>${esc(statusText)}</span>
                    ${f.currentRoomCode ? `<span>· #${esc(f.currentRoomCode)}</span>` : ''}
                  </div>
                </div>
                <div class="friend-row__actions">
                  ${
                    activeRoom
                      ? `<button class="btn btn--primary btn--sm" data-invite-friend="${esc(f.id)}">📨 ${esc(t('inviteToGame'))}</button>`
                      : ''
                  }
                  <button class="btn btn--danger btn--sm" data-remove-friend="${esc(f.friendshipId)}" data-other-id="${esc(f.id)}">✕</button>
                </div>
              </div>
            `;
          })
          .join('')
      : `
        <div class="empty-state" style="padding:32px 16px;">
          <div class="empty-state__icon">👥</div>
          <h4 class="empty-state__title">${esc(t('noFriendsYet'))}</h4>
          <p class="empty-state__desc" style="margin-bottom:0;">${esc(t('noFriendsDesc'))}</p>
        </div>
      `;

    const incomingHtml = (state.incomingRequests || [])
      .map(
        (r) => `
        <div class="friend-row">
          <div class="avatar avatar--sm" style="background:${esc(r.avatarColor)};">${esc(r.avatarEmoji || '🃏')}</div>
          <div class="friend-row__meta">
            <div class="friend-row__name">${esc(r.displayName)}</div>
            <div class="friend-row__sub">@${esc(r.username || '')}</div>
          </div>
          <div class="friend-row__actions">
            <button class="btn btn--primary btn--sm" data-accept-req="${esc(r.friendshipId)}" data-other-id="${esc(r.id)}">${esc(t('accept'))}</button>
            <button class="btn btn--ghost btn--sm" data-decline-req="${esc(r.friendshipId)}" data-other-id="${esc(r.id)}">${esc(t('decline'))}</button>
          </div>
        </div>
      `
      )
      .join('');

    const outgoingHtml = (state.outgoingRequests || [])
      .map(
        (r) => `
        <div class="friend-row">
          <div class="avatar avatar--sm" style="background:${esc(r.avatarColor)};">${esc(r.avatarEmoji || '🃏')}</div>
          <div class="friend-row__meta">
            <div class="friend-row__name">${esc(r.displayName)}</div>
            <div class="friend-row__sub">@${esc(r.username || '')}</div>
          </div>
          <div class="friend-row__actions">
            <span class="badge badge--soon">${esc(t('requestSent'))}</span>
            <button class="btn btn--ghost btn--sm" data-decline-req="${esc(r.friendshipId)}" data-other-id="${esc(r.id)}">✕</button>
          </div>
        </div>
      `
      )
      .join('');

    return `
      <div class="view-panel">
        ${guestCallout}
        ${invitesHtml}

        <div class="friends-grid">
          <section class="surface">
            <div class="section-head" style="margin-bottom:12px;">
              <h3 class="section-head__title">${esc(t('yourFriends'))} (${(state.friends || []).length})</h3>
              <button class="btn btn--ghost btn--sm" id="friendsRefreshBtn">🔄 ${esc(t('refresh'))}</button>
            </div>
            ${friendsHtml}
          </section>

          <aside style="display:flex;flex-direction:column;gap:16px;">
            <div class="surface">
              <h3 class="section-head__title" style="margin-bottom:10px;">🔎 ${esc(t('addFriend'))}</h3>
              <form class="friend-search-bar" id="friendSearchForm">
                <input type="text" class="input" id="friendSearchInput" placeholder="${esc(t('searchPlayersPlaceholder'))}" />
                <button type="submit" class="btn btn--primary btn--sm">${esc(t('searchBtn'))}</button>
              </form>
              ${searchHtml}
            </div>

            ${
              incomingHtml
                ? `<div class="surface"><h3 class="section-head__title" style="margin-bottom:10px;">📥 ${esc(t('incomingRequests'))} (${state.incomingRequests.length})</h3>${incomingHtml}</div>`
                : ''
            }

            ${
              outgoingHtml
                ? `<div class="surface"><h3 class="section-head__title" style="margin-bottom:10px;">📤 ${esc(t('outgoingRequests'))} (${state.outgoingRequests.length})</h3>${outgoingHtml}</div>`
                : ''
            }
          </aside>
        </div>
      </div>
    `;
  }

  function renderLeaderboardView() {
    const t = window.HubI18n.t;
    const esc = window.HubUI.escapeHtml;
    const rows = window.HubState.state.leaderboard || [];

    if (!rows.length) {
      return `
        <div class="view-panel">
          <div class="empty-state" style="max-width:620px;margin:24px auto;">
            <div class="empty-state__icon">🏆</div>
            <h2 class="empty-state__title">${esc(t('leaderboardTitle'))}</h2>
            <p class="empty-state__desc">${esc(t('noLeaderboardYet'))}</p>
            <button class="btn btn--ghost btn--sm" id="lbRefreshBtn">🔄 ${esc(t('refresh'))}</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="view-panel">
        <div class="surface" style="overflow-x:auto;">
          <div class="section-head">
            <h2 class="section-head__title">🏆 ${esc(t('leaderboardTitle'))} — Codenames</h2>
            <button class="btn btn--ghost btn--sm" id="lbRefreshBtn">🔄 ${esc(t('refresh'))}</button>
          </div>
          <table class="lb-table">
            <thead>
              <tr>
                <th>${esc(t('rankCol'))}</th>
                <th>${esc(t('playerCol'))}</th>
                <th class="num">${esc(t('winsLabel'))}</th>
                <th class="num">${esc(t('lossesLabel'))}</th>
                <th class="num">${esc(t('winRateCol'))}</th>
                <th class="num">${esc(t('streakLabel'))}</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((r) => {
                  const pct = r.gamesPlayed > 0 ? Math.round((r.wins / r.gamesPlayed) * 100) : 0;
                  const medal = r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : `#${r.rank}`;
                  return `
                    <tr>
                      <td><strong>${medal}</strong></td>
                      <td>
                        <div style="display:flex;align-items:center;gap:10px;">
                          <div class="avatar avatar--sm" style="background:${esc(r.avatarColor)};">${esc(r.avatarEmoji || '🃏')}</div>
                          <div>
                            <div style="font-weight:700;">${esc(r.displayName)}</div>
                            <div style="font-size:11.5px;color:var(--text-muted);">${r.username ? '@' + esc(r.username) : esc(r.playerCode || '')}</div>
                          </div>
                        </div>
                      </td>
                      <td class="num" style="color:var(--accent-emerald);font-weight:700;">${r.wins}</td>
                      <td class="num">${r.losses}</td>
                      <td class="num">${pct}%</td>
                      <td class="num">${r.bestStreak}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  window.HubSocialViews = {
    openAuthModal,
    openProfileModal,
    renderFriendsView,
    renderLeaderboardView,
  };
})();
