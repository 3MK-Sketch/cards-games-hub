(function () {
  'use strict';

  const { t, getLang, setLang } = window.HubI18n;
  const { state, setPlayerName, getServerUrl, setServerUrlOverride, setSoundEnabled, saveSession, clearSession } =
    window.HubState;
  const { escapeHtml, toast, openModal, closeModal, copyText, playTone } = window.HubUI;
  const socket = window.HubSocket;

  let publicRefreshTimer = null;
  let lobbyFriendsLoadedForCode = null;

  function applyStaticTranslations() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      el.textContent = t(key);
    });
    const lang = getLang();
    document.querySelectorAll('#uiLangToggle button').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-lang') === lang);
    });
    updateSidebarProfile();
    updateConnectionUI();
  }

  function updateSidebarProfile() {
    const avatar = document.getElementById('sidebarAvatar');
    const nameEl = document.getElementById('sidebarPlayerName');
    const dot = document.getElementById('sidebarStatusDot');
    const statusText = document.getElementById('sidebarStatusText');
    if (avatar) {
      const prof = state.profile;
      avatar.textContent = (prof && prof.avatarEmoji) ? prof.avatarEmoji : (state.playerName || 'P').slice(0, 1).toUpperCase();
      avatar.style.background = (prof && prof.avatarColor) ? prof.avatarColor : 'linear-gradient(135deg, #f59e0b, #d97706)';
    }
    const authBtn = document.getElementById('topbarAuthBtn');
    if (authBtn) {
      const isSignedIn = Boolean(state.profile && state.profile.username && !state.profile.isGuest);
      authBtn.textContent = isSignedIn ? '@' + state.profile.username : t('signIn');
    }
    const fBadge = document.getElementById('friendsNavBadge');
    if (fBadge) {
      const pending = (state.incomingRequests || []).length + (state.invites || []).length;
      fBadge.textContent = String(pending);
      fBadge.classList.toggle('hidden', pending === 0);
    }
    if (nameEl) nameEl.textContent = state.playerName;
    if (dot) dot.className = `status-dot ${state.connectionStatus === 'online' ? 'online' : state.connectionStatus === 'offline' ? 'offline' : 'connecting'}`;
    if (statusText) {
      statusText.textContent =
        state.connectionStatus === 'online'
          ? t('online')
          : state.connectionStatus === 'offline'
            ? t('offline')
            : state.connectionStatus === 'reconnecting'
              ? t('reconnecting')
              : t('connecting');
    }
  }

  function updateConnectionUI() {
    const dot = document.getElementById('connDot');
    const label = document.getElementById('connLabel');
    const countBadge = document.getElementById('onlineCountBadge');
    if (dot) dot.className = `status-dot ${state.connectionStatus === 'online' ? 'online' : state.connectionStatus === 'offline' ? 'offline' : 'connecting'}`;
    if (label) {
      label.textContent =
        state.connectionStatus === 'online'
          ? t('online')
          : state.connectionStatus === 'offline'
            ? t('offline')
            : state.connectionStatus === 'reconnecting'
              ? t('reconnecting')
              : t('connecting');
    }
    if (countBadge) {
      if (state.connectionStatus === 'online' && state.onlineCount > 0) {
        countBadge.textContent = String(state.onlineCount);
        countBadge.classList.remove('hidden');
      } else {
        countBadge.classList.add('hidden');
      }
    }
    updateSidebarProfile();
  }

  function setActiveNav(route) {
    const navRoute = route === 'lobby' || route === 'game' ? 'play' : route;
    document.querySelectorAll('#navList .nav-item').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-nav') === navRoute);
    });
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar')?.classList.remove('is-open');
    document.getElementById('sidebarBackdrop')?.classList.remove('is-open');
  }

  function navigate(route) {
    // If leaving active lobby/game nav explicitly via sidebar while still in room, let user jump back or view other tabs
    state.route = route;
    setActiveNav(route);
    closeMobileSidebar();
    if (route === 'friends' && socket.isConnected()) { socket.request('friends:overview').then(() => renderPage()); }
    if (route === 'leaderboard' && socket.isConnected()) { socket.request('leaderboard:get', { gameId: 'codenames' }).then(() => renderPage()); }
    renderPage();
  }

  function getTitleForRoute(route) {
    switch (route) {
      case 'home': return t('navHome');
      case 'play': return t('navPlay');
      case 'games': return t('navGames');
      case 'rooms': return t('navRooms');
      case 'friends': return t('navFriends');
      case 'leaderboard': return t('navLeaderboard');
      case 'settings': return t('navSettings');
      case 'lobby': return state.currentRoom ? state.currentRoom.name : t('navPlay');
      case 'game': return window.HubGames.getLocalizedGameName(state.currentRoom?.gameId || 'codenames', getLang());
      default: return t('appName');
    }
  }

  // ---------- Views ----------

  function renderGameCard(game) {
    const lang = getLang();
    const isPlayable = game.status === 'playable';
    return `
      <article class="game-card ${isPlayable ? 'is-playable' : ''}">
        <div class="game-card__banner" style="background:${game.gradient};">
          <div class="game-card__icon">${game.icon}</div>
          <span class="badge ${isPlayable ? 'badge--live' : 'badge--soon'}">
            ${escapeHtml(isPlayable ? t('playableNow') : t('comingSoon'))}
          </span>
        </div>
        <div class="game-card__body">
          <h3 class="game-card__title">${escapeHtml(game.name[lang] || game.name.en)}</h3>
          <p class="game-card__desc">${escapeHtml(game.description[lang] || game.description.en)}</p>
          <div class="game-card__meta">
            <span>👥 ${game.minPlayers}–${game.maxPlayers} ${escapeHtml(t('players'))}</span>
            ${game.badgeKey ? `<span class="badge badge--gold">${escapeHtml(t(game.badgeKey))}</span>` : ''}
          </div>
          ${
            isPlayable
              ? `<button class="btn btn--primary" data-play-game="${game.id}">${escapeHtml(t('playNow'))}</button>`
              : `<button class="btn btn--ghost" disabled>${escapeHtml(t('comingSoon'))}</button>`
          }
        </div>
      </article>
    `;
  }

  function renderHomeView() {
    const featured = window.HubGames.catalog.map(renderGameCard).join('');
    const lang = getLang();
    const heroTitle = lang === 'ar' ? 'كل الألعاب.\nفي مكان واحد.' : 'Every game.\nOne place.';
    const heroDesc = lang === 'ar' ? 'اجمع أصدقاءك، خطط لحركتك، واصنعوا لحظات لا تُنسى حول الطاولة.' : 'Bring your friends, make your move, and create unforgettable moments around the table.';
    const tableOpen = lang === 'ar' ? 'الطاولة جاهزة للعب' : 'THE TABLE IS OPEN';
    const collectionTitle = lang === 'ar' ? 'مجموعة الألعاب' : 'The Game Collection';
    const collectionDesc = lang === 'ar' ? 'مجموعة متجددة من الألعاب للاستمتاع بها مع الأصدقاء.' : 'A growing collection of games to enjoy together.';
    const prof = state.profile || {};
    const stats = Array.isArray(prof.stats) ? prof.stats : [];
    const totalGames = stats.reduce((n, x) => n + Number(x.gamesPlayed || 0), 0);
    const totalWins = stats.reduce((n, x) => n + Number(x.wins || 0), 0);
    const xp = totalGames * 100 + totalWins * 150;
    const level = Math.floor(Math.sqrt(xp / 250)) + 1;
    return `
      <div class="view-panel hub-home">
        <section class="hub-hero">
          <div class="hub-hero__content">
            <div class="hub-kicker"><span class="hub-kicker__dot"></span> ${escapeHtml(tableOpen)}</div>
            <h2 class="hub-hero__title">${lang === 'ar' ? 'كل الألعاب.<br><span>في مكان واحد.</span>' : 'Every game.<br><span>One place.</span>'}</h2>
            <p class="hub-hero__desc">${escapeHtml(heroDesc)}</p>
            <div class="hub-hero__actions">
              <button class="btn btn--primary btn--lg" id="homeQuickPlayBtn">⚡ ${escapeHtml(t('quickPlay'))}</button>
              <button class="btn btn--secondary btn--lg" id="homeCreateRoomBtn">＋ ${escapeHtml(t('createRoom'))}</button>
              <button class="btn btn--ghost btn--lg" id="homeJoinRoomBtn">↗ ${escapeHtml(t('joinRoom'))}</button>
            </div>
          </div>
          <div class="hub-hero__art" aria-hidden="true"><div class="hub-orbit hub-orbit--one"></div><div class="hub-orbit hub-orbit--two"></div><div class="hub-playing-card hub-playing-card--back">♠</div><div class="hub-playing-card hub-playing-card--front"><small>CARDS GAMES HUB</small><strong>♛</strong><span>PLAY TOGETHER</span></div><div class="hub-spark hub-spark--one">✦</div><div class="hub-spark hub-spark--two">✧</div></div>
        </section>
        <section class="hub-overview">
          <div class="hub-overview__intro"><span>YOUR HUB</span><h3>Ready when you are.</h3><p>Jump back in, find a table, or explore what's coming next.</p></div>
          <div class="hub-overview__stats"><div><strong>${totalGames}</strong><span>GAMES PLAYED</span></div><div><strong>${totalWins}</strong><span>VICTORIES</span></div><div><strong>LV. ${level}</strong><span>PLAYER LEVEL</span></div></div>
        </section>
        <section class="hub-games-section">
          <div class="section-head"><div><span class="hub-section-kicker">PICK YOUR NEXT MOVE</span><h3 class="section-head__title">${escapeHtml(collectionTitle)}</h3><p class="hub-section-desc">${escapeHtml(collectionDesc)}</p></div><button class="btn btn--ghost btn--sm" id="homeAllGamesBtn">${escapeHtml(t('viewAllGames'))} →</button></div>
          <div class="games-grid">${featured}</div>
        </section>
      </div>`;
  }

  function renderPlayView() {
    const resumeBanner = state.currentRoom
      ? `
        <div class="surface" style="margin-bottom:20px;border-color:var(--border-accent);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
          <div>
            <strong>🎮 ${escapeHtml(state.currentRoom.name)} (${escapeHtml(state.currentRoom.code)})</strong>
            <div style="font-size:13px;color:var(--text-muted);">${escapeHtml(t('online'))} · ${state.currentRoom.players.length} ${escapeHtml(t('players'))}</div>
          </div>
          <button class="btn btn--primary" id="resumeRoomBtn">${escapeHtml(t('playNow'))}</button>
        </div>
      `
      : '';

    return `
      <div class="view-panel">
        <div class="section-head">
          <div>
            <h2 class="section-head__title" style="font-size:24px;">${escapeHtml(t('playHubTitle'))}</h2>
            <p style="margin:4px 0 0;color:var(--text-muted);">${escapeHtml(t('playHubDesc'))}</p>
          </div>
        </div>
        ${resumeBanner}
        <section class="action-grid" style="grid-template-columns:repeat(auto-fit,minmax(230px,1fr));">
          <button class="action-tile" id="playQuickPlay">
            <span class="action-tile__icon">⚡</span>
            <span class="action-tile__title">${escapeHtml(t('quickPlay'))}</span>
            <span class="action-tile__desc">${escapeHtml(t('quickPlayDesc'))}</span>
          </button>
          <button class="action-tile" id="playCreateRoom">
            <span class="action-tile__icon">➕</span>
            <span class="action-tile__title">${escapeHtml(t('createRoom'))}</span>
            <span class="action-tile__desc">${escapeHtml(t('createRoomDesc'))}</span>
          </button>
          <button class="action-tile" id="playJoinRoom">
            <span class="action-tile__icon">🔑</span>
            <span class="action-tile__title">${escapeHtml(t('joinRoom'))}</span>
            <span class="action-tile__desc">${escapeHtml(t('joinRoomDesc'))}</span>
          </button>
          <button class="action-tile" id="playBrowseRooms">
            <span class="action-tile__icon">🌐</span>
            <span class="action-tile__title">${escapeHtml(t('browseRooms'))}</span>
            <span class="action-tile__desc">${escapeHtml(t('browseRoomsDesc'))}</span>
          </button>
        </section>

        <div class="surface">
          <h3 style="margin:0 0 10px;">📖 ${escapeHtml(t('howToPlay'))}</h3>
          <ul style="margin:0;padding-inline-start:20px;color:var(--text-secondary);line-height:1.8;">
            <li>${escapeHtml(t('rule1'))}</li>
            <li>${escapeHtml(t('rule2'))}</li>
            <li>${escapeHtml(t('rule3'))}</li>
            <li>${escapeHtml(t('rule4'))}</li>
          </ul>
        </div>
      </div>
    `;
  }

  function renderGamesView() {
    return `
      <div class="view-panel">
        <div class="section-head">
          <h2 class="section-head__title" style="font-size:24px;">${escapeHtml(t('navGames'))}</h2>
          <span class="badge badge--gold">${escapeHtml(t('howItWorks'))}</span>
        </div>
        <div class="games-grid">${window.HubGames.catalog.map(renderGameCard).join('')}</div>
      </div>
    `;
  }

  function renderRoomsView() {
    const lang = getLang();
    const rooms = state.publicRooms || [];

    const listHtml = rooms.length
      ? `<div class="rooms-list">${rooms
          .map((room) => {
            const gameName = window.HubGames.getLocalizedGameName(room.gameId, lang);
            const isFull = room.playerCount >= room.maxPlayers;
            const isPlaying = room.status === 'playing';
            const canJoin = !isFull && !isPlaying;
            const statusBadge =
              room.status === 'lobby'
                ? `<span class="badge badge--live">${escapeHtml(t('inLobby'))}</span>`
                : room.status === 'playing'
                  ? `<span class="badge badge--gold">${escapeHtml(t('inProgress'))}</span>`
                  : `<span class="badge badge--soon">${escapeHtml(t('ended'))}</span>`;
            const boardLangText =
              room.language === 'ar' ? t('langAr') : room.language === 'en' ? t('langEn') : t('langBi');

            return `
              <article class="room-card">
                <div class="room-card__top">
                  <div>
                    <h4 class="room-card__name">${escapeHtml(room.name)}</h4>
                    <div class="room-card__game">${escapeHtml(gameName)}</div>
                  </div>
                  ${statusBadge}
                </div>
                <div class="room-card__meta">
                  <span>👥 ${room.playerCount}/${room.maxPlayers}</span>
                  <span>🌐 ${escapeHtml(boardLangText)}</span>
                  <span>👑 ${escapeHtml(room.hostName)}</span>
                  ${room.hasPassword ? `<span>🔒 ${escapeHtml(t('protected'))}</span>` : ''}
                </div>
                <div class="room-card__foot">
                  <span style="font-size:12px;color:var(--text-dim);letter-spacing:0.08em;font-weight:700;">#${escapeHtml(room.code)}</span>
                  <button
                    class="btn ${canJoin ? 'btn--primary' : 'btn--ghost'} btn--sm"
                    data-join-public="${escapeHtml(room.code)}"
                    data-has-password="${room.hasPassword ? '1' : '0'}"
                    ${canJoin ? '' : 'disabled'}
                  >
                    ${escapeHtml(isPlaying ? t('inProgress') : isFull ? t('full') : t('join'))}
                  </button>
                </div>
              </article>
            `;
          })
          .join('')}</div>`
      : `
        <div class="empty-state">
          <div class="empty-state__icon">🃏</div>
          <h3 class="empty-state__title">${escapeHtml(t('noPublicRooms'))}</h3>
          <p class="empty-state__desc">${escapeHtml(t('noPublicRoomsDesc'))}</p>
          <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
            <button class="btn btn--primary" id="emptyQuickPlayBtn">⚡ ${escapeHtml(t('quickPlay'))}</button>
            <button class="btn btn--secondary" id="emptyCreateRoomBtn">➕ ${escapeHtml(t('createRoom'))}</button>
          </div>
        </div>
      `;

    return `
      <div class="view-panel">
        <div class="rooms-toolbar">
          <div>
            <h2 class="section-head__title" style="font-size:24px;">${escapeHtml(t('publicRoomsTitle'))}</h2>
            <div style="font-size:12.5px;color:var(--text-muted);">🟢 ${escapeHtml(t('autoUpdating'))}</div>
          </div>
          <div class="rooms-toolbar__actions">
            <button class="btn btn--ghost btn--sm" id="refreshRoomsBtn">🔄 ${escapeHtml(t('refresh'))}</button>
            <button class="btn btn--secondary btn--sm" id="roomsJoinCodeBtn">🔑 ${escapeHtml(t('joinRoom'))}</button>
            <button class="btn btn--primary btn--sm" id="roomsCreateBtn">➕ ${escapeHtml(t('createRoom'))}</button>
          </div>
        </div>
        ${listHtml}
      </div>
    `;
  }

  function renderTeamSlotPlayers(players, isHost, youId) {
    if (!players.length) {
      return `<div class="role-empty">${escapeHtml(t('emptySlot'))}</div>`;
    }
    return players
      .map(
        (p) => `
        <div class="player-chip ${p.id === youId ? 'is-you' : ''} ${p.connected ? '' : 'is-offline'}">
          <div class="avatar avatar--sm" style="background:${escapeHtml(p.avatarColor)};">${escapeHtml((p.name || 'P').slice(0, 1))}</div>
          <div class="player-chip__meta">
            <div class="player-chip__name">
              <span>${escapeHtml(p.name)}</span>
              ${p.isHost ? `<span class="badge badge--gold" style="padding:1px 6px;font-size:10px;">${escapeHtml(t('host'))}</span>` : ''}
              ${p.id === youId ? `<span class="badge badge--soon" style="padding:1px 6px;font-size:10px;">${escapeHtml(t('you'))}</span>` : ''}
            </div>
            <div class="player-chip__sub">
              ${p.connected ? (p.ready ? `✅ ${escapeHtml(t('ready'))}` : `⏳ ${escapeHtml(t('notReady'))}`) : `⚠️ ${escapeHtml(t('disconnected'))}`}
            </div>
          </div>
          ${
            isHost && p.id !== youId
              ? `<button class="btn btn--danger btn--sm" data-kick-id="${escapeHtml(p.id)}" title="${escapeHtml(t('kick'))}">✕</button>`
              : ''
          }
        </div>
      `
      )
      .join('');
  }

  function renderLobbyView() {
    const room = state.currentRoom;
    if (!room) {
      navigate('play');
      return '';
    }
    if (room.gameId === 'uno') {
      const lang = getLang();
      const isAr = lang === 'ar';
      const me = room.players.find((p) => p.id === room.youId);
      const isHost = room.hostId === room.youId;
      const roomIsFull = room.players.length >= room.maxPlayers;
      const roomPlayerIds = new Set(room.players.map((p) => p.id));
      const lobbyFriends = (state.friends || []).filter((f) => !roomPlayerIds.has(f.id));

      const seatsHtml = Array.from({ length: Math.min(room.maxPlayers || 10, 10) }, (_, idx) => {
        const p = room.players[idx];
        if (!p) {
          return `<div class="uno-seat-row is-empty">
            <div class="avatar avatar--sm" style="background:rgba(255,255,255,0.06);color:#64748b;">?</div>
            <div style="flex:1;min-width:0;">
              <div style="font-size:13px;font-weight:700;color:#64748b;">${isAr ? 'مقعد فارغ' : 'Open Seat'}</div>
              <div class="uno-seat-status" style="font-size:11px;color:#64748b;">${isAr ? 'في انتظار لاعب...' : 'Waiting for player...'}</div>
            </div>
            <span style="font-size:10px;opacity:0.5;">#${idx + 1}</span>
          </div>`;
        }
        return `<div class="uno-seat-row ${p.ready ? 'is-ready' : ''} ${p.id === room.youId ? 'is-you' : ''}">
          <div class="avatar avatar--sm" style="background:${escapeHtml(p.avatarColor || '#f59e0b')};">${escapeHtml((p.name || 'P')[0].toUpperCase())}</div>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong style="font-size:13px;">${escapeHtml(p.name || 'Player')}</strong>
              ${p.id === room.hostId ? `<span class="badge badge--gold">${isAr ? 'المضيف' : 'Host'}</span>` : ''}
              ${p.id === room.youId ? `<span class="badge">${isAr ? 'أنت' : 'You'}</span>` : ''}
            </div>
            <div class="uno-seat-status" style="font-size:11px;">${p.ready ? (isAr ? '✓ جاهز' : '✓ Ready') : (isAr ? '• في الانتظار' : '• Waiting')}</div>
          </div>
          <span style="font-size:10px;opacity:0.5;">#${idx + 1}</span>
        </div>`;
      }).join('');

      const friendsHtml = lobbyFriends.length
        ? lobbyFriends.map((f) => `
            <div class="lobby-friend-row">
              <div class="avatar avatar--sm" style="background:${escapeHtml(f.avatarColor || '#475569')};">${escapeHtml(f.avatarEmoji || '🃏')}</div>
              <div class="lobby-friend-row__meta">
                <strong>${escapeHtml(f.displayName || f.username || 'Friend')}</strong>
                <span>@${escapeHtml(f.username || '')}</span>
              </div>
              <button class="btn btn--primary btn--sm" data-lobby-invite-friend="${escapeHtml(f.id)}" ${roomIsFull ? 'disabled' : ''}>${isAr ? 'دعوة' : 'Invite'}</button>
            </div>`).join('')
        : `<p class="text-muted text-sm">${isAr ? 'لا يوجد أصدقاء لدعوتهم حالياً.' : 'No friends available to invite.'}</p>`;

      return `
        <div class="uno-shell">
          <div class="uno-lobby-header">
            <div>
              <h2>${escapeHtml(room.name)}</h2>
              <div style="display:flex;gap:8px;align-items:center;margin-top:6px;font-size:12px;opacity:0.85;">
                <span class="badge badge--gold">UNO</span>
                <span>${room.isPublic ? (isAr ? '🌐 عامة' : '🌐 Public') : (isAr ? '🔒 خاصة' : '🔒 Private')}</span>
                <span>👥 ${room.players.length}/${Math.min(room.maxPlayers || 10, 10)}</span>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <div>
                <div style="font-size:10px;text-transform:uppercase;opacity:0.7;">${isAr ? 'رمز الغرفة' : 'Room Code'}</div>
                <div style="font-size:20px;font-weight:900;letter-spacing:0.14em;color:#fbbf24;">${escapeHtml(room.code)}</div>
              </div>
              <button class="btn btn--ghost btn--sm" id="btnCopyCode">📋 ${escapeHtml(t('copyCode'))}</button>
            </div>
          </div>

          <div class="uno-players-panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <h3 style="margin:0;">👥 ${isAr ? 'اللاعبون' : 'Players'} <span class="badge badge--gold">${room.players.length}/${Math.min(room.maxPlayers || 10, 10)}</span></h3>
            </div>
            <div class="uno-seats-grid">${seatsHtml}</div>
          </div>

          <div class="lobby-actions-bar" style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px;">
            <button class="btn btn--secondary" id="btnToggleReady">${me?.ready ? (isAr ? '↩️ إلغاء الجاهزية' : '↩️ Unready') : (isAr ? '✅ جاهز' : '✅ Ready')}</button>
            ${isHost ? `<button class="btn btn--primary" id="btnStartGame" ${room.players.length < 2 ? 'disabled' : ''}>🚀 ${isAr ? 'ابدأ اللعبة' : 'Start Game'}</button>` : ''}
            <button class="btn btn--danger" id="btnLeaveRoom">${escapeHtml(t('leaveRoom'))}</button>
          </div>

          <div class="card" style="margin-top:16px;padding:16px;">
            <h4 style="margin-bottom:10px;">👥 ${isAr ? 'أصدقاؤك' : 'Your Friends'}</h4>
            ${friendsHtml}
          </div>
        </div>
      `;
    }

    const me = room.players.find((p) => p.id === room.youId);
    const isHost = room.hostId === room.youId;
    const redSpy = room.players.filter((p) => p.team === 'red' && p.role === 'spymaster');
    const redOps = room.players.filter((p) => p.team === 'red' && p.role === 'operative');
    const blueSpy = room.players.filter((p) => p.team === 'blue' && p.role === 'spymaster');
    const blueOps = room.players.filter((p) => p.team === 'blue' && p.role === 'operative');

    const connected = room.players.filter((p) => p.connected);
    const canStart =
      connected.length >= 4 &&
      redSpy.filter((p) => p.connected).length === 1 &&
      blueSpy.filter((p) => p.connected).length === 1 &&
      redOps.filter((p) => p.connected).length >= 1 &&
      blueOps.filter((p) => p.connected).length >= 1;

    const boardLang = room.settings.language || 'bilingual';
    const roomIsFull = room.players.length >= room.maxPlayers;
    const roomPlayerIds = new Set(room.players.map((p) => p.id));
    const lobbyFriends = (state.friends || []).filter((f) => !roomPlayerIds.has(f.id));
    const lobbyInviteFriendsHtml = lobbyFriends.length
      ? lobbyFriends.map((f) => {
          const online = f.status && f.status !== 'offline';
          return `
            <div class="lobby-friend-row">
              <div class="avatar avatar--sm" style="background:${escapeHtml(f.avatarColor || '#475569')};">${escapeHtml(f.avatarEmoji || '🃏')}</div>
              <div class="lobby-friend-row__meta">
                <strong>${escapeHtml(f.displayName || f.username || 'Friend')}</strong>
                <span>@${escapeHtml(f.username || '')} · ${escapeHtml(online ? t('online') : t('offline'))}</span>
              </div>
              <button class="btn btn--primary btn--sm" data-lobby-invite-friend="${escapeHtml(f.id)}" ${roomIsFull ? 'disabled' : ''}>📨 ${escapeHtml(t('inviteToGame'))}</button>
            </div>`;
        }).join('')
      : `<div class="lobby-invite-empty">${escapeHtml((state.friends || []).length ? t('noFriendsYet') : t('noFriendsDesc'))}</div>`;

    return `
      <div class="view-panel">
        <header class="lobby-header">
          <div class="lobby-header__info">
            <h2>${escapeHtml(room.name)}</h2>
            <div class="lobby-header__sub">
              <span class="badge badge--gold">${escapeHtml(window.HubGames.getLocalizedGameName(room.gameId, getLang()))}</span>
              <span>${room.isPublic ? '🌐 ' + escapeHtml(t('publicOpt').split(' ')[0]) : '🔒 ' + escapeHtml(t('privateOpt').split(' ')[0])}</span>
              ${room.hasPassword ? `<span>🛡️ ${escapeHtml(t('protected'))}</span>` : ''}
              <span>👥 ${room.players.length}/${room.maxPlayers}</span>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
            ${room.game && (room.status === 'playing' || room.status === 'ended') ? `<button class="btn btn--primary" id="lobbyReturnGameBtn">🎮 ${escapeHtml(t('returnToGame') || 'Return to Game')}</button>` : ''}
            <div class="room-code-box">
              <div>
                <div class="room-code-box__label">${escapeHtml(t('lobbyCode'))}</div>
                <div class="room-code-box__value">${escapeHtml(room.code)}</div>
              </div>
              <button class="btn btn--secondary btn--sm" id="lobbyCopyCodeBtn">📋 ${escapeHtml(t('copyCode'))}</button>
            </div>
          </div>
        </header>

        <div class="lobby-grid">
          <!-- Red Team -->
          <section class="team-panel team-panel--red">
            <div class="team-panel__head">
              <h3 class="team-panel__title">🔴 ${escapeHtml(t('redTeam'))}</h3>
              <span class="badge badge--red">${redSpy.length + redOps.length}</span>
            </div>
            <div class="team-panel__body">
              <div class="role-slot">
                <div class="role-slot__head">
                  <span class="role-slot__label">👑 ${escapeHtml(t('spymaster'))}</span>
                  ${
                    me && me.team === 'red' && me.role === 'spymaster'
                      ? `<span class="badge badge--gold">${escapeHtml(t('you'))}</span>`
                      : `<button class="btn btn--ghost btn--sm" data-select-team="red" data-select-role="spymaster">${escapeHtml(t('joinSlot'))}</button>`
                  }
                </div>
                ${renderTeamSlotPlayers(redSpy, isHost, room.youId)}
              </div>

              <div class="role-slot">
                <div class="role-slot__head">
                  <span class="role-slot__label">🎯 ${escapeHtml(t('operatives'))}</span>
                  ${
                    me && me.team === 'red' && me.role === 'operative'
                      ? `<span class="badge badge--gold">${escapeHtml(t('you'))}</span>`
                      : `<button class="btn btn--ghost btn--sm" data-select-team="red" data-select-role="operative">${escapeHtml(t('joinSlot'))}</button>`
                  }
                </div>
                ${renderTeamSlotPlayers(redOps, isHost, room.youId)}
              </div>
            </div>
          </section>

          <!-- Blue Team -->
          <section class="team-panel team-panel--blue">
            <div class="team-panel__head">
              <h3 class="team-panel__title">🔵 ${escapeHtml(t('blueTeam'))}</h3>
              <span class="badge badge--blue">${blueSpy.length + blueOps.length}</span>
            </div>
            <div class="team-panel__body">
              <div class="role-slot">
                <div class="role-slot__head">
                  <span class="role-slot__label">👑 ${escapeHtml(t('spymaster'))}</span>
                  ${
                    me && me.team === 'blue' && me.role === 'spymaster'
                      ? `<span class="badge badge--gold">${escapeHtml(t('you'))}</span>`
                      : `<button class="btn btn--ghost btn--sm" data-select-team="blue" data-select-role="spymaster">${escapeHtml(t('joinSlot'))}</button>`
                  }
                </div>
                ${renderTeamSlotPlayers(blueSpy, isHost, room.youId)}
              </div>

              <div class="role-slot">
                <div class="role-slot__head">
                  <span class="role-slot__label">🎯 ${escapeHtml(t('operatives'))}</span>
                  ${
                    me && me.team === 'blue' && me.role === 'operative'
                      ? `<span class="badge badge--gold">${escapeHtml(t('you'))}</span>`
                      : `<button class="btn btn--ghost btn--sm" data-select-team="blue" data-select-role="operative">${escapeHtml(t('joinSlot'))}</button>`
                  }
                </div>
                ${renderTeamSlotPlayers(blueOps, isHost, room.youId)}
              </div>
            </div>
          </section>

          <!-- Controls -->
          <aside class="lobby-controls">
            <div class="surface">
              <h4 style="margin:0 0 12px;">${escapeHtml(isHost ? t('hostControls') : t('roomSettings'))}</h4>

              <div class="field">
                <label>${escapeHtml(t('roomLanguageLabel'))}</label>
                ${
                  isHost
                    ? `
                      <div class="lang-toggle" id="lobbyLangToggle" style="width:100%;">
                        <button type="button" data-rlang="en" class="${boardLang === 'en' ? 'is-active' : ''}" style="flex:1;">EN</button>
                        <button type="button" data-rlang="ar" class="${boardLang === 'ar' ? 'is-active' : ''}" style="flex:1;">عربي</button>
                        <button type="button" data-rlang="bilingual" class="${boardLang === 'bilingual' ? 'is-active' : ''}" style="flex:1;">EN+AR</button>
                      </div>
                    `
                    : `<div style="font-weight:700;color:var(--accent-gold-light);">${escapeHtml(boardLang === 'ar' ? t('langAr') : boardLang === 'en' ? t('langEn') : t('langBi'))}</div>`
                }
              </div>

              <div class="lobby-requirement ${canStart ? 'is-ready' : ''}" style="margin-bottom:14px;">
                ${escapeHtml(canStart ? t('reqMet') : t('reqNotMet'))}
              </div>

              <div style="display:flex;flex-direction:column;gap:8px;">
                <button class="btn btn--secondary" id="lobbyToggleReadyBtn">
                  ${me && me.ready ? `✅ ${escapeHtml(t('ready'))}` : `⏳ ${escapeHtml(t('toggleReady'))}`}
                </button>
                ${
                  isHost
                    ? `<button class="btn btn--primary btn--lg" id="lobbyStartGameBtn" ${canStart ? '' : 'disabled'}>🚀 ${escapeHtml(t('startGame'))}</button>`
                    : `<div style="text-align:center;font-size:12.5px;color:var(--text-muted);padding:6px 0;">${escapeHtml(t('waitingForHost'))}</div>`
                }
                <button class="btn btn--danger" id="lobbyLeaveBtn">🚪 ${escapeHtml(t('leaveRoom'))}</button>
              </div>
            </div>
            <div class="surface lobby-invite-panel">
              <div class="lobby-invite-panel__head">
                <h4>👥 ${escapeHtml(t('yourFriends'))}</h4>
                <span>${(state.friends || []).length}</span>
              </div>
              <p class="lobby-invite-panel__hint">${escapeHtml(t('inviteToGame'))}</p>
              ${roomIsFull ? `<div class="lobby-invite-empty">Room is full</div>` : lobbyInviteFriendsHtml}
            </div>
          </aside>
        </div>
      </div>
    `;
  }

  function renderGameView() {
    const room = state.currentRoom;
    if (!room || !room.game) {
      navigate('lobby');
      return '';
    }
    if (room.gameId === 'uno' && window.UnoView) {
      setTimeout(() => {
        const mount = document.getElementById('unoGameMount');
        if (mount) {
          window.UnoView.renderUnoView(mount, {
            game: room.game,
            secret: room.secret || {},
            lang: getLang(),
            onDraw: () => socket.request('game:action', { action: 'draw_card' }),
            onCallUno: () => socket.request('game:action', { action: 'call_uno' }),
            onPlayCard: (cardIndex, jitter) => socket.request('game:action', { action: 'play_card', cardIndex, jitter }),
          });
        }
      }, 0);
      return '<div id="unoGameMount"></div>';
    }
    return window.HubCodenamesView.render(room, {
      onClue: async (word, count) => {
        const res = await socket.request('game:action', {
          action: 'submit_clue',
          data: { word, count },
        });
        if (!res.ok) toast(res.error, 'error');
      },
      onReveal: async (cardIndex) => {
        const res = await socket.request('game:action', {
          action: 'reveal_card',
          data: { cardIndex },
        });
        if (!res.ok) {
          toast(res.error, 'error');
        } else if (res.outcome === 'correct' || res.outcome === 'correct_turn_end') {
          playTone('correct');
        } else if (res.outcome === 'assassin') {
          playTone('assassin');
        } else {
          playTone('wrong');
        }
      },
      onEndTurn: async () => {
        const res = await socket.request('game:action', { action: 'end_turn', data: {} });
        if (!res.ok) toast(res.error, 'error');
      },
      onCopyCode: async (code) => {
        if (await copyText(code)) toast(t('copied'), 'success');
      },
      onLeave: leaveCurrentRoom,
      onNewGame: async () => {
        const res = await socket.request('game:start');
        if (!res.ok) toast(res.error, 'error');
      },
      onReturnLobby: async () => {
        const res = await socket.request('game:return_lobby');
        if (!res.ok) toast(res.error, 'error');
      },
      onChangeLanguage: async (language) => {
        const res = await socket.request('room:settings', { language });
        if (!res.ok) toast(res.error, 'error');
      },
    });
  }

  function renderPlaceholderView(icon, title, desc) {
    return `
      <div class="view-panel">
        <div class="empty-state" style="max-width:620px;margin:24px auto;">
          <div class="empty-state__icon">${icon}</div>
          <h2 class="empty-state__title" style="font-size:24px;">${escapeHtml(title)}</h2>
          <p class="empty-state__desc">${escapeHtml(desc)}</p>
          <span class="badge badge--gold">${escapeHtml(t('comingSoon'))}</span>
        </div>
      </div>
    `;
  }

  function renderSettingsView() {
    const lang = getLang();
    return `
      <div class="view-panel" style="max-width:680px;">
        <div class="surface" style="margin-bottom:18px;">
          <h3 style="margin:0 0 14px;">👤 ${escapeHtml(t('settingsProfile'))}</h3>
          <form id="settingsProfileForm" style="display:flex;gap:10px;flex-wrap:wrap;">
            <input type="text" class="input" id="settingsNameInput" value="${escapeHtml(state.playerName)}" maxlength="24" style="flex:1;min-width:180px;" />
            <button type="submit" class="btn btn--primary">${escapeHtml(t('save'))}</button>
          </form>
        </div>

        <div class="surface" style="margin-bottom:18px;">
          <div class="toggle-row">
            <div>
              <strong>🌐 ${escapeHtml(t('settingsInterface'))}</strong>
            </div>
            <div class="lang-toggle" id="settingsLangToggle">
              <button type="button" data-slang="en" class="${lang === 'en' ? 'is-active' : ''}">English</button>
              <button type="button" data-slang="ar" class="${lang === 'ar' ? 'is-active' : ''}">العربية</button>
            </div>
          </div>

          <div class="toggle-row">
            <div>
              <strong>🔊 ${escapeHtml(t('settingsAudio'))}</strong>
              <div style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(t('settingsAudioDesc'))}</div>
            </div>
            <input type="checkbox" id="settingsSoundCheck" ${state.soundEnabled ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--accent-gold);cursor:pointer;" />
          </div>
        </div>

        <div class="surface">
          <h3 style="margin:0 0 6px;">🖥️ ${escapeHtml(t('settingsServer'))}</h3>
          <p style="margin:0 0 12px;font-size:13px;color:var(--text-muted);">${escapeHtml(t('settingsServerDesc'))}</p>
          <form id="settingsServerForm">
            <div class="field">
              <input type="url" class="input" id="settingsServerInput" value="${escapeHtml(getServerUrl())}" placeholder="https://api.yourdomain.com" />
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="submit" class="btn btn--primary">${escapeHtml(t('save'))}</button>
              <button type="button" class="btn btn--ghost" id="settingsServerResetBtn">${escapeHtml(t('serverReset'))}</button>
            </div>
          </form>
        </div>
        ${state.profile && !state.profile.isGuest ? `
        <div class="surface account-danger-zone">
          <div><span class="danger-eyebrow">ACCOUNT CONTROL</span><h3>Delete account</h3><p>This permanently removes your Cards Games Hub profile and account. This action cannot be undone.</p></div>
          <button type="button" class="btn btn--danger" id="deleteAccountBtn">Delete my account</button>
        </div>` : ''}
      </div>
    `;
  }

  // ---------- Modals & Actions ----------

  function openProfileModal() {
    openModal({
      title: t('profileTitle'),
      bodyHtml: `
        <form id="modalProfileForm">
          <div class="field">
            <label for="modalNameInput">${escapeHtml(t('playerNameLabel'))}</label>
            <input type="text" class="input" id="modalNameInput" value="${escapeHtml(state.playerName)}" maxlength="24" placeholder="${escapeHtml(t('playerNamePlaceholder'))}" required />
          </div>
          <div class="modal__actions">
            <button type="button" class="btn btn--ghost" id="modalCancelBtn">${escapeHtml(t('cancel'))}</button>
            <button type="submit" class="btn btn--primary">${escapeHtml(t('save'))}</button>
          </div>
        </form>
      `,
      onMount() {
        document.getElementById('modalCancelBtn')?.addEventListener('click', closeModal);
        document.getElementById('modalProfileForm')?.addEventListener('submit', (e) => {
          e.preventDefault();
          const val = document.getElementById('modalNameInput')?.value || '';
          setPlayerName(val);
          updateSidebarProfile();
          closeModal();
          toast(t('save'), 'success');
        });
      },
    });
  }

  function openCreateRoomModal(defaultGameId = 'codenames') {
    const lang = getLang();
    const defaultRoomName = lang === 'ar' ? `طاولة ${state.playerName}` : `${state.playerName}'s Table`;
    openModal({
      title: t('createRoomTitle'),
      bodyHtml: `
        <form id="createRoomForm">
          <div class="field">
            <label>${escapeHtml(t('roomNameLabel'))}</label>
            <input type="text" class="input" id="crName" maxlength="36" value="${escapeHtml(defaultRoomName)}" placeholder="${escapeHtml(t('roomNamePlaceholder'))}" required />
          </div>
          <div class="field">
            <label>${escapeHtml(t('gameLabel'))}</label>
            <select class="select" id="crGame">
              <option value="codenames" ${defaultGameId === 'codenames' ? 'selected' : ''}>${escapeHtml(window.HubGames.getLocalizedGameName('codenames', lang))}</option>
              <option value="uno" ${defaultGameId === 'uno' ? 'selected' : ''}>${escapeHtml(window.HubGames.getLocalizedGameName('uno', lang))}</option>
            </select>
          </div>
          <div class="field">
            <label>${escapeHtml(t('visibilityLabel'))}</label>
            <select class="select" id="crVisibility">
              <option value="public">${escapeHtml(t('publicOpt'))}</option>
              <option value="private">${escapeHtml(t('privateOpt'))}</option>
            </select>
          </div>
          <div class="field">
            <label>${escapeHtml(t('roomLanguageLabel'))}</label>
            <select class="select" id="crLang">
              <option value="bilingual">${escapeHtml(t('langBi'))}</option>
              <option value="en">${escapeHtml(t('langEn'))}</option>
              <option value="ar">${escapeHtml(t('langAr'))}</option>
            </select>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div class="field">
              <label>${escapeHtml(t('maxPlayersLabel'))}</label>
              <input type="number" class="input" id="crMax" min="4" max="16" value="12" />
            </div>
            <div class="field">
              <label>${escapeHtml(t('passwordOptional'))}</label>
              <input type="password" class="input" id="crPassword" maxlength="32" placeholder="${escapeHtml(t('passwordPlaceholder'))}" />
            </div>
          </div>
          <div class="modal__actions">
            <button type="button" class="btn btn--ghost" id="crCancelBtn">${escapeHtml(t('cancel'))}</button>
            <button type="submit" class="btn btn--primary">${escapeHtml(t('createRoom'))}</button>
          </div>
        </form>
      `,
      onMount() {
        document.getElementById('crCancelBtn')?.addEventListener('click', closeModal);
        document.getElementById('createRoomForm')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            playerName: state.playerName,
            roomName: document.getElementById('crName')?.value,
            gameId: document.getElementById('crGame')?.value || 'codenames',
            isPublic: document.getElementById('crVisibility')?.value === 'public',
            language: document.getElementById('crLang')?.value || 'bilingual',
            maxPlayers: Number.parseInt(document.getElementById('crMax')?.value, 10) || 12,
            password: document.getElementById('crPassword')?.value || '',
          };
          const res = await socket.request('room:create', payload);
          if (!res.ok) {
            toast(res.error, 'error');
            return;
          }
          closeModal();
          state.currentRoom = res.room;
          saveSession(res.room.code, res.reconnectToken);
          navigate('lobby');
        });
      },
    });
  }

  function openJoinRoomModal(prefillCode = '') {
    openModal({
      title: t('joinRoomTitle'),
      bodyHtml: `
        <form id="joinRoomForm">
          <div class="field">
            <label>${escapeHtml(t('roomCodeLabel'))}</label>
            <input type="text" class="input input--code" id="jrCode" maxlength="10" value="${escapeHtml(prefillCode)}" placeholder="${escapeHtml(t('roomCodePlaceholder'))}" required autocomplete="off" />
          </div>
          <div class="field">
            <label>${escapeHtml(t('passwordOptional'))}</label>
            <input type="password" class="input" id="jrPassword" maxlength="32" placeholder="${escapeHtml(t('passwordPlaceholder'))}" />
          </div>
          <div class="modal__actions">
            <button type="button" class="btn btn--ghost" id="jrCancelBtn">${escapeHtml(t('cancel'))}</button>
            <button type="submit" class="btn btn--primary">${escapeHtml(t('join'))}</button>
          </div>
        </form>
      `,
      onMount() {
        document.getElementById('jrCancelBtn')?.addEventListener('click', closeModal);
        document.getElementById('joinRoomForm')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const code = document.getElementById('jrCode')?.value || '';
          const password = document.getElementById('jrPassword')?.value || '';
          await attemptJoinRoom(code, password);
        });
      },
    });
  }

  async function attemptJoinRoom(code, password = '') {
    const res = await socket.request('room:join', {
      code,
      password,
      playerName: state.playerName,
    });
    if (!res.ok) {
      if (res.requiresPassword) {
        openJoinRoomModal(code);
        toast(t('passwordPromptTitle'), 'info');
      } else {
        toast(res.error, 'error');
      }
      return;
    }
    closeModal();
    state.currentRoom = res.room;
    saveSession(res.room.code, res.reconnectToken);
    navigate(res.room.status === 'playing' || res.room.status === 'ended' ? 'game' : 'lobby');
  }

  async function doQuickPlay() {
    const res = await socket.request('room:quick_play', {
      gameId: 'codenames',
      playerName: state.playerName,
      language: getLang() === 'ar' ? 'ar' : 'bilingual',
    });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    state.currentRoom = res.room;
    saveSession(res.room.code, res.reconnectToken);
    navigate('lobby');
  }

  async function leaveCurrentRoom() {
    await socket.request('room:leave');
    clearSession();
    state.currentRoom = null;
    state.lastKnownGameHistoryLen = 0;
    navigate('play');
  }

  // ---------- Bind Page Events ----------

  function bindPageEvents() {
    const route = state.route;

    // Playable game card buttons
    document.querySelectorAll('[data-play-game]').forEach((btn) => {
      btn.addEventListener('click', () => openCreateRoomModal(btn.getAttribute('data-play-game')));
    });

    if (route === 'home') {
      document.getElementById('homeQuickPlayBtn')?.addEventListener('click', doQuickPlay);
      document.getElementById('tileQuickPlay')?.addEventListener('click', doQuickPlay);
      document.getElementById('homeCreateRoomBtn')?.addEventListener('click', () => openCreateRoomModal('codenames'));
      document.getElementById('tileCreateRoom')?.addEventListener('click', () => openCreateRoomModal('codenames'));
      document.getElementById('homeJoinRoomBtn')?.addEventListener('click', () => openJoinRoomModal());
      document.getElementById('tileJoinRoom')?.addEventListener('click', () => openJoinRoomModal());
      document.getElementById('homeBrowseRoomsBtn')?.addEventListener('click', () => navigate('rooms'));
      document.getElementById('tileBrowseRooms')?.addEventListener('click', () => navigate('rooms'));
      document.getElementById('homeAllGamesBtn')?.addEventListener('click', () => navigate('games'));
    }

    if (route === 'play') {
      document.getElementById('resumeRoomBtn')?.addEventListener('click', () => {
        if (!state.currentRoom) return;
        navigate(state.currentRoom.status === 'playing' || state.currentRoom.status === 'ended' ? 'game' : 'lobby');
      });
      document.getElementById('playQuickPlay')?.addEventListener('click', doQuickPlay);
      document.getElementById('playCreateRoom')?.addEventListener('click', () => openCreateRoomModal('codenames'));
      document.getElementById('playJoinRoom')?.addEventListener('click', () => openJoinRoomModal());
      document.getElementById('playBrowseRooms')?.addEventListener('click', () => navigate('rooms'));
    }

    if (route === 'rooms') {
      document.getElementById('refreshRoomsBtn')?.addEventListener('click', async () => {
        const res = await socket.request('rooms:list');
        if (res.ok) {
          state.publicRooms = res.rooms || [];
          renderPage();
        } else {
          toast(res.error, 'error');
        }
      });
      document.getElementById('roomsJoinCodeBtn')?.addEventListener('click', () => openJoinRoomModal());
      document.getElementById('roomsCreateBtn')?.addEventListener('click', () => openCreateRoomModal('codenames'));
      document.getElementById('emptyQuickPlayBtn')?.addEventListener('click', doQuickPlay);
      document.getElementById('emptyCreateRoomBtn')?.addEventListener('click', () => openCreateRoomModal('codenames'));

      document.querySelectorAll('[data-join-public]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const code = btn.getAttribute('data-join-public');
          const hasPw = btn.getAttribute('data-has-password') === '1';
          if (hasPw) {
            openJoinRoomModal(code);
          } else {
            attemptJoinRoom(code);
          }
        });
      });
    }

    if (route === 'lobby') {
      document.getElementById('lobbyReturnGameBtn')?.addEventListener('click', () => {
        if (state.currentRoom?.game) navigate('game');
      });

      const roomCodeForFriends = state.currentRoom?.code;
      if (roomCodeForFriends && lobbyFriendsLoadedForCode !== roomCodeForFriends && state.profile) {
        lobbyFriendsLoadedForCode = roomCodeForFriends;
        socket.request('friends:overview').then((res) => {
          if (res.ok && state.route === 'lobby' && state.currentRoom?.code === roomCodeForFriends) renderPage();
        }).catch(() => {});
      }

      document.querySelectorAll('[data-lobby-invite-friend]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const toUserId = btn.getAttribute('data-lobby-invite-friend');
          const currentRoom = state.currentRoom;
          if (!currentRoom) return;
          btn.disabled = true;
          const res = await socket.request('invite:send', { toUserId, roomCode: currentRoom.code });
          if (!res.ok) {
            btn.disabled = false;
            return toast(res.error, 'error');
          }
          btn.textContent = '✓ ' + t('inviteSentToast');
          toast(t('inviteSentToast'), 'success');
        });
      });

      document.getElementById('lobbyCopyCodeBtn')?.addEventListener('click', async () => {
        if (state.currentRoom && (await copyText(state.currentRoom.code))) {
          toast(t('copied'), 'success');
        }
      });

      document.querySelectorAll('[data-select-team]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const team = btn.getAttribute('data-select-team');
          const role = btn.getAttribute('data-select-role');
          const res = await socket.request('room:select', { team, role });
          if (!res.ok) toast(res.error, 'error');
        });
      });

      document.querySelectorAll('[data-kick-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const playerId = btn.getAttribute('data-kick-id');
          const res = await socket.request('room:kick', { playerId });
          if (!res.ok) toast(res.error, 'error');
        });
      });

      document.getElementById('lobbyLangToggle')?.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await socket.request('room:settings', { language: btn.getAttribute('data-rlang') });
          if (!res.ok) toast(res.error, 'error');
        });
      });

      document.getElementById('lobbyToggleReadyBtn')?.addEventListener('click', async () => {
        const me = state.currentRoom?.players.find((p) => p.id === state.currentRoom.youId);
        const res = await socket.request('room:select', { ready: !(me && me.ready) });
        if (!res.ok) toast(res.error, 'error');
      });

      document.getElementById('lobbyStartGameBtn')?.addEventListener('click', async () => {
        const res = await socket.request('game:start');
        if (!res.ok) toast(res.error, 'error');
      });

      document.getElementById('lobbyLeaveBtn')?.addEventListener('click', leaveCurrentRoom);
    }

    
    if (route === 'friends') {
      document.getElementById('friendsAuthBtn')?.addEventListener('click', () => window.HubSocialViews.openAuthModal('register'));
      document.getElementById('friendsRefreshBtn')?.addEventListener('click', async () => {
        await socket.request('friends:overview');
        renderPage();
      });
      document.getElementById('friendSearchForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = document.getElementById('friendSearchInput')?.value || '';
        const res = await socket.request('friends:search', { query: q });
        if (!res.ok) return toast(res.error, 'error');
        state.searchResults = res.players || [];
        renderPage();
      });
      document.querySelectorAll('[data-add-friend]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await socket.request('friends:add', { targetUserId: btn.getAttribute('data-add-friend') });
          if (!res.ok) return toast(res.error, 'error');
          toast(t('requestSent'), 'success');
          state.searchResults = null;
          renderPage();
        });
      });
      document.querySelectorAll('[data-accept-req]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await socket.request('friends:respond', {
            friendshipId: btn.getAttribute('data-accept-req'),
            action: 'accept',
            otherUserId: btn.getAttribute('data-other-id'),
          });
          if (!res.ok) return toast(res.error, 'error');
          renderPage();
        });
      });
      document.querySelectorAll('[data-decline-req]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await socket.request('friends:respond', {
            friendshipId: btn.getAttribute('data-decline-req'),
            action: 'decline',
            otherUserId: btn.getAttribute('data-other-id'),
          });
          if (!res.ok) return toast(res.error, 'error');
          renderPage();
        });
      });
      document.querySelectorAll('[data-remove-friend]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await socket.request('friends:remove', {
            friendshipId: btn.getAttribute('data-remove-friend'),
            otherUserId: btn.getAttribute('data-other-id'),
          });
          if (!res.ok) return toast(res.error, 'error');
          renderPage();
        });
      });
      document.querySelectorAll('[data-invite-friend]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!state.currentRoom) return;
          const res = await socket.request('invite:send', {
            toUserId: btn.getAttribute('data-invite-friend'),
            roomCode: state.currentRoom.code,
          });
          if (!res.ok) return toast(res.error, 'error');
          toast(t('inviteSentToast'), 'success');
        });
      });
      document.querySelectorAll('[data-join-invite]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const invId = btn.getAttribute('data-invite-id');
          const code = btn.getAttribute('data-join-invite');
          await socket.request('invite:dismiss', { inviteId: invId });
          await attemptJoinRoom(code);
        });
      });
      document.querySelectorAll('[data-dismiss-invite]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await socket.request('invite:dismiss', { inviteId: btn.getAttribute('data-dismiss-invite') });
          renderPage();
        });
      });
    }

    if (route === 'leaderboard') {
      document.getElementById('lbRefreshBtn')?.addEventListener('click', async () => {
        await socket.request('leaderboard:get', { gameId: 'codenames' });
        renderPage();
      });
    }

    if (route === 'settings') {
      document.getElementById('settingsProfileForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        setPlayerName(document.getElementById('settingsNameInput')?.value || '');
        updateSidebarProfile();
        toast(t('save'), 'success');
      });

      document.getElementById('settingsLangToggle')?.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          setLang(btn.getAttribute('data-slang'));
          applyStaticTranslations();
          renderPage();
        });
      });

      document.getElementById('settingsSoundCheck')?.addEventListener('change', (e) => {
        setSoundEnabled(e.target.checked);
      });

      document.getElementById('settingsServerForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        setServerUrlOverride(document.getElementById('settingsServerInput')?.value || '');
        toast(t('serverSaved'), 'info');
        socket.connect();
      });

      document.getElementById('settingsServerResetBtn')?.addEventListener('click', () => {
        setServerUrlOverride('');
        const input = document.getElementById('settingsServerInput');
        if (input) input.value = getServerUrl();
        toast(t('serverSaved'), 'info');
        socket.connect();
      });
      document.getElementById('deleteAccountBtn')?.addEventListener('click', () => {
        openModal({ title: 'Permanently delete account?', bodyHtml: `<p>This deletes your account and profile permanently. Enter <strong>DELETE</strong> to confirm.</p><input class="input" id="deleteAccountConfirm" placeholder="Type DELETE" autocomplete="off" /><div class="modal__actions"><button class="btn btn--ghost" id="cancelDeleteAccount" type="button">Cancel</button><button class="btn btn--danger" id="confirmDeleteAccount" type="button" disabled>Delete permanently</button></div>`, onMount(modalEl) {
          const input = modalEl.querySelector('#deleteAccountConfirm');
          const confirm = modalEl.querySelector('#confirmDeleteAccount');
          input?.addEventListener('input', () => { confirm.disabled = input.value.trim() !== 'DELETE'; });
          modalEl.querySelector('#cancelDeleteAccount')?.addEventListener('click', closeModal);
          confirm?.addEventListener('click', async () => {
            confirm.disabled = true; confirm.textContent = 'Deleting…';
            const res = await socket.request('auth:delete-account');
            if (!res.ok) { toast(res.error || 'Account deletion failed.', 'error', 7000); confirm.disabled = false; confirm.textContent = 'Delete permanently'; return; }
            closeModal(); state.profile = null; state.currentRoom = null; navigate('home'); toast('Your account has been deleted.', 'success');
          });
        }});
      });
    }
  }

  function renderPage() {
    const titleEl = document.getElementById('topbarTitle');
    if (titleEl) titleEl.textContent = getTitleForRoute(state.route);

    const container = document.getElementById('pageContent');
    if (!container) return;

    let html = '';
    switch (state.route) {
      case 'home': html = renderHomeView(); break;
      case 'play': html = renderPlayView(); break;
      case 'games': html = renderGamesView(); break;
      case 'rooms': html = renderRoomsView(); break;
      case 'lobby': html = renderLobbyView(); break;
      case 'game': html = renderGameView(); break;
      case 'friends': html = window.HubSocialViews.renderFriendsView(); break;
      case 'leaderboard': html = window.HubSocialViews.renderLeaderboardView(); break;
      case 'settings': html = renderSettingsView(); break;
      default: html = renderHomeView();
    }

    container.innerHTML = html;
    bindPageEvents();
  }

  // ---------- Socket Events ----------

  socket.on('status', (status) => {
    state.connectionStatus = status;
    updateConnectionUI();
  });

  socket.on('rooms:public_list', (payload) => {
    state.publicRooms = payload?.rooms || [];
    if (typeof payload?.onlineCount === 'number') {
      state.onlineCount = payload.onlineCount;
      updateConnectionUI();
    }
    if (state.route === 'rooms') {
      renderPage();
    }
  });

  socket.on('room:reconnected', (room) => {
    state.currentRoom = room;
    toast(t('reconnectedMsg'), 'success');
    navigate(room.status === 'playing' || room.status === 'ended' ? 'game' : 'lobby');
  });

  socket.on('room:state', (room) => {
    const prevRoom = state.currentRoom;
    state.currentRoom = room;

    // Play subtle audio cue when a new clue is added by anyone
    if (room.game && Array.isArray(room.game.history)) {
      const len = room.game.history.length;
      if (len > state.lastKnownGameHistoryLen) {
        const latest = room.game.history[len - 1];
        if (latest && latest.type === 'clue' && state.lastKnownGameHistoryLen > 0) {
          playTone('clue');
        }
      }
      state.lastKnownGameHistoryLen = len;
    } else {
      state.lastKnownGameHistoryLen = 0;
    }

    if (room.status === 'playing' || room.status === 'ended') {
      if (state.route === 'lobby' || !prevRoom || state.route === 'game') {
        state.route = 'game';
        setActiveNav('play');
        renderPage();
      }
    } else if (room.status === 'lobby') {
      if (state.route === 'game' || state.route === 'lobby') {
        state.route = 'lobby';
        setActiveNav('play');
        renderPage();
      }
    }
  });

  socket.on('profile:updated', () => { updateSidebarProfile(); });
  socket.on('friends:updated', () => {
    updateSidebarProfile();
    if (state.route === 'friends') renderPage();
  });
  socket.on('invite:received', (inv) => {
    toast(`${inv.fromName || 'Friend'} ${t('invitedYou')} ${inv.roomCode || ''}`, 'info', 5500);
    updateSidebarProfile();
    if (state.route === 'friends') renderPage();
  });

  socket.on('room:kicked', () => {
    state.currentRoom = null;
    state.lastKnownGameHistoryLen = 0;
    toast(t('kickedMsg'), 'error', 4500);
    navigate('play');
  });

  // ---------- Boot ----------

  function init() {
    applyStaticTranslations();

    document.querySelectorAll('#navList .nav-item').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.getAttribute('data-nav')));
    });

    document.getElementById('uiLangToggle')?.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        setLang(btn.getAttribute('data-lang'));
        applyStaticTranslations();
        renderPage();
      });
    });

    document.getElementById('sidebarProfileBtn')?.addEventListener('click', () => window.HubSocialViews.openProfileModal(() => { updateSidebarProfile(); renderPage(); }));
    document.getElementById('topbarAuthBtn')?.addEventListener('click', () => {
      const isSignedIn = Boolean(state.profile && state.profile.username && !state.profile.isGuest);
      if (isSignedIn) {
        window.HubSocialViews.openProfileModal(() => { updateSidebarProfile(); renderPage(); });
      } else {
        window.HubSocialViews.openAuthModal('login');
      }
    });

    document.getElementById('mobileMenuBtn')?.addEventListener('click', () => {
      document.getElementById('sidebar')?.classList.toggle('is-open');
      document.getElementById('sidebarBackdrop')?.classList.toggle('is-open');
    });

    document.getElementById('sidebarBackdrop')?.addEventListener('click', closeMobileSidebar);

    renderPage();
    socket.connect();

    // Periodic fallback refresh for public rooms
    const refreshMs = window.HUB_CONFIG?.PUBLIC_ROOMS_REFRESH_MS || 12000;
    publicRefreshTimer = setInterval(() => {
      if (state.route === 'rooms' && socket.isConnected()) {
        socket.request('rooms:list').then((res) => {
          if (res.ok) {
            state.publicRooms = res.rooms || [];
            renderPage();
          }
        });
      }
    }, refreshMs);

    window.addEventListener('beforeunload', () => {
      if (publicRefreshTimer) clearInterval(publicRefreshTimer);
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
