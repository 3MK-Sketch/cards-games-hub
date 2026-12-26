(function () {
  'use strict';

  function renderCardContent(card, boardLang) {
    const esc = window.HubUI.escapeHtml;
    if (boardLang === 'en') {
      return `<div class="cn-card__en">${esc(card.en)}</div>`;
    }
    if (boardLang === 'ar') {
      return `<div class="cn-card__ar">${esc(card.ar)}</div>`;
    }
    // bilingual
    return `
      <div class="cn-card__en">${esc(card.en)}</div>
      <div class="cn-card__ar">${esc(card.ar)}</div>
    `;
  }

  function formatHistoryItem(entry, t, boardLang) {
    const esc = window.HubUI.escapeHtml;
    const teamClass = entry.team === 'red' ? 'team-red' : entry.team === 'blue' ? 'team-blue' : '';
    const teamLabel = entry.team === 'red' ? t('redTeam') : t('blueTeam');

    if (entry.type === 'start') {
      return `<div class="cn-history-item ${teamClass}">🎬 ${esc(t('startedGame'))} <strong>${esc(teamLabel)}</strong></div>`;
    }
    if (entry.type === 'clue') {
      return `<div class="cn-history-item ${teamClass}">💬 <strong>${esc(entry.playerName)}</strong> ${esc(t('gaveClue'))}: <strong>${esc(entry.word)} (${esc(entry.displayCount)})</strong></div>`;
    }
    if (entry.type === 'guess') {
      const word = boardLang === 'ar' ? entry.ar : boardLang === 'en' ? entry.en : `${entry.en} / ${entry.ar}`;
      const badge =
        entry.color === 'red'
          ? '🟥'
          : entry.color === 'blue'
            ? '🟦'
            : entry.color === 'assassin'
              ? '💀'
              : '⬜';
      return `<div class="cn-history-item ${teamClass}">${badge} <strong>${esc(entry.playerName)}</strong> ${esc(t('revealedCard'))} <strong>${esc(word)}</strong></div>`;
    }
    if (entry.type === 'end_turn') {
      return `<div class="cn-history-item ${teamClass}">⏭️ <strong>${esc(entry.playerName)}</strong> ${esc(t('endedTurn'))}</div>`;
    }
    if (entry.type === 'win') {
      const winText = entry.team === 'red' ? t('redWins') : t('blueWins');
      return `<div class="cn-history-item ${teamClass}">🏆 <strong>${esc(winText)}</strong></div>`;
    }
    return '';
  }

  function render(room, handlers) {
    const t = window.HubI18n.t;
    const esc = window.HubUI.escapeHtml;
    const game = room.game;
    if (!game) return '';

    const me = room.players.find((p) => p.id === room.youId);
    const isHost = room.hostId === room.youId;
    const isSpymaster = me && me.role === 'spymaster';
    const isMyTurn = me && me.team === game.turn && game.phase !== 'ended';
    const canGiveClue = isMyTurn && isSpymaster && game.phase === 'clue';
    const canGuess = isMyTurn && !isSpymaster && game.phase === 'guess';
    const boardLang = game.language || room.settings.language || 'bilingual';

    const turnLabel =
      game.phase === 'ended'
        ? t('matchEnded')
        : game.turn === 'red'
          ? t('turnRed')
          : t('turnBlue');
    const turnClass =
      game.phase === 'ended'
        ? 'cn-turn-badge--ended'
        : game.turn === 'red'
          ? 'cn-turn-badge--red'
          : 'cn-turn-badge--blue';

    const myTeamLabel = me ? (me.team === 'red' ? t('redTeam') : t('blueTeam')) : '';
    const myRoleLabel = me ? (me.role === 'spymaster' ? t('spymaster') : t('operative')) : '';

    // Victory banner
    let victoryHtml = '';
    if (game.phase === 'ended') {
      const winTitle = game.winner === 'red' ? t('redWins') : t('blueWins');
      const winSub = game.winReason === 'assassin' ? t('winByAssassin') : t('winByAgents');
      victoryHtml = `
        <div class="cn-victory cn-victory--${game.winner}">
          <h2>🏆 ${esc(winTitle)}</h2>
          <p>${esc(winSub)}</p>
          <div class="cn-victory__actions">
            ${isHost ? `<button class="btn btn--primary" id="cnNewGameBtn">🔄 ${esc(t('newGame'))}</button>` : ''}
            ${isHost ? `<button class="btn btn--secondary" id="cnBackLobbyBtn">${esc(t('backToLobby'))}</button>` : ''}
            <button class="btn btn--ghost" id="cnLeaveGameBtn">${esc(t('leaveRoom'))}</button>
          </div>
        </div>
      `;
    }

    // Clue bar
    let clueBarHtml = '';
    if (game.phase !== 'ended') {
      if (canGiveClue) {
        clueBarHtml = `
          <div class="cn-clue-bar is-spymaster">
            <form class="cn-clue-form" id="cnClueForm">
              <input type="text" class="input" id="cnClueWord" maxlength="32" placeholder="${esc(t('cluePlaceholder'))}" autocomplete="off" required />
              <select class="select" id="cnClueCount">
                <option value="1">1</option>
                <option value="2" selected>2</option>
                <option value="3">3</option>
                <option value="4">4</option>
                <option value="5">5</option>
                <option value="6">6</option>
                <option value="7">7</option>
                <option value="8">8</option>
                <option value="9">9</option>
                <option value="0">0</option>
                <option value="unlimited">∞</option>
              </select>
              <button type="submit" class="btn btn--primary">${esc(t('giveClue'))}</button>
            </form>
          </div>
        `;
      } else if (game.phase === 'clue') {
        clueBarHtml = `
          <div class="cn-clue-bar ${isSpymaster ? 'is-spymaster' : ''}">
            <span style="color:var(--text-secondary);font-weight:600;">⏳ ${esc(t('waitingClue'))}</span>
            <span class="badge ${game.turn === 'red' ? 'badge--red' : 'badge--blue'}">${esc(turnLabel)}</span>
          </div>
        `;
      } else if (game.phase === 'guess' && game.currentClue) {
        const guessesText =
          game.currentClue.count <= 0 ? t('unlimited') : String(game.guessesLeft);
        const canEndTurn = canGuess && (game.guessesMadeThisTurn >= 1 || game.currentClue.count <= 0);
        clueBarHtml = `
          <div class="cn-clue-bar ${isSpymaster ? 'is-spymaster' : ''}">
            <div class="cn-active-clue">
              <span class="cn-active-clue__word">${esc(game.currentClue.word)}</span>
              <span class="cn-active-clue__num">${esc(game.currentClue.displayCount)}</span>
              <span class="cn-guesses-pill">${esc(t('guessesLeft'))}: ${esc(guessesText)}</span>
            </div>
            <div>
              ${
                canEndTurn
                  ? `<button type="button" class="btn btn--secondary btn--sm" id="cnEndTurnBtn">⏭️ ${esc(t('endTurn'))}</button>`
                  : `<span style="font-size:12.5px;color:var(--text-muted);">${esc(t('waitingGuess'))}</span>`
              }
            </div>
          </div>
        `;
      }
    }

    // 5x5 Board
    const cardsHtml = game.cards
      .map((card) => {
        const classes = ['cn-card'];
        if (boardLang === 'bilingual') classes.push('is-bilingual');

        let tagHtml = '';
        let stampHtml = '';
        if (card.revealed) {
          classes.push('is-revealed', `rev-${card.color}`);
          const icon =
            card.color === 'red' ? '🔴' : card.color === 'blue' ? '🔵' : card.color === 'assassin' ? '💀' : '▫️';
          stampHtml = `<span class="cn-card__stamp">${icon}</span>`;
        } else {
          if (game.canSeeKey && card.color) {
            classes.push(`key-${card.color}`);
            const keyLabel =
              card.color === 'red'
                ? 'R'
                : card.color === 'blue'
                  ? 'B'
                  : card.color === 'assassin'
                    ? '☠'
                    : 'N';
            tagHtml = `<span class="cn-card__key-tag">${keyLabel}</span>`;
          }
          if (canGuess) {
            classes.push('is-clickable');
          }
        }

        return `
          <button
            type="button"
            class="${classes.join(' ')}"
            data-card-index="${card.index}"
            ${canGuess && !card.revealed ? '' : 'disabled'}
          >
            ${tagHtml}
            ${renderCardContent(card, boardLang)}
            ${stampHtml}
          </button>
        `;
      })
      .join('');

    // History (newest first)
    const historyHtml = game.history
      .slice()
      .reverse()
      .map((h) => formatHistoryItem(h, t, boardLang))
      .join('');

    // Players list
    const playersHtml = room.players
      .map((p) => {
        const teamDot = p.team === 'red' ? '🔴' : '🔵';
        const roleIcon = p.role === 'spymaster' ? '👑' : '🎯';
        return `
          <div class="cn-mini-player ${p.connected ? '' : 'is-offline'}">
            <div class="cn-mini-player__left">
              <span>${teamDot}</span>
              <span class="cn-mini-player__name">${portrait(p.avatarEmoji)} ${esc(p.name)}${p.id === room.youId ? ` (${esc(t('you'))})` : ''}</span>
            </div>
            <span>${roleIcon}${p.connected ? '' : ' ⚠️'}</span>
          </div>
        `;
      })
      .join('');

    const html = `
      <div class="cn-layout">
        <div class="cn-main">
          ${victoryHtml}
          <div class="cn-scoreboard">
            <div class="cn-team-pill cn-team-pill--red ${game.turn === 'red' && game.phase !== 'ended' ? 'is-turn' : ''}">
              <div class="cn-team-pill__count">${game.remaining.red}</div>
              <div class="cn-team-pill__info">
                <span class="cn-team-pill__name">${esc(t('redTeam'))}</span>
                <span class="cn-team-pill__sub">${esc(t('agentsLeft'))}</span>
              </div>
            </div>

            <div class="cn-turn-center">
              <div class="cn-turn-badge ${turnClass}">${esc(turnLabel)}</div>
              <div class="cn-role-indicator">${esc(t('yourRole'))}: <strong>${esc(myTeamLabel)} · ${esc(myRoleLabel)}</strong></div>
            </div>

            <div class="cn-team-pill cn-team-pill--blue ${game.turn === 'blue' && game.phase !== 'ended' ? 'is-turn' : ''}">
              <div class="cn-team-pill__count">${game.remaining.blue}</div>
              <div class="cn-team-pill__info">
                <span class="cn-team-pill__name">${esc(t('blueTeam'))}</span>
                <span class="cn-team-pill__sub">${esc(t('agentsLeft'))}</span>
              </div>
            </div>
          </div>

          ${clueBarHtml}

          <div class="cn-board" id="cnBoard">
            ${cardsHtml}
          </div>
        </div>

        <aside class="cn-side">
          <div class="cn-panel">
            <h4 class="cn-panel__title">
              <span>${esc(t('lobbyCode'))}: <strong style="color:var(--accent-gold-light);letter-spacing:0.12em;">${esc(room.code)}</strong></span>
              <button type="button" class="btn btn--ghost btn--sm" id="cnCopyCodeBtn">📋</button>
            </h4>
            ${
              isHost
                ? `
                  <div class="field" style="margin-bottom:10px;">
                    <label>${esc(t('roomLanguageLabel'))}</label>
                    <div class="lang-toggle" id="cnBoardLangToggle" style="width:100%;justify-content:space-between;">
                      <button type="button" data-blang="en" class="${boardLang === 'en' ? 'is-active' : ''}" style="flex:1;">EN</button>
                      <button type="button" data-blang="ar" class="${boardLang === 'ar' ? 'is-active' : ''}" style="flex:1;">عربي</button>
                      <button type="button" data-blang="bilingual" class="${boardLang === 'bilingual' ? 'is-active' : ''}" style="flex:1;">EN+AR</button>
                    </div>
                  </div>
                `
                : `<div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">${esc(t('roomLanguageLabel'))}: <strong>${esc(boardLang === 'ar' ? t('langAr') : boardLang === 'en' ? t('langEn') : t('langBi'))}</strong></div>`
            }
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${isHost && game.phase !== 'ended' ? `<button type="button" class="btn btn--secondary btn--sm" id="cnBackLobbySideBtn" style="flex:1;">${esc(t('backToLobby'))}</button>` : ''}
              <button type="button" class="btn btn--danger btn--sm" id="cnLeaveSideBtn" style="flex:1;">${esc(t('leaveRoom'))}</button>
            </div>
          </div>

          <div class="cn-panel">
            <h4 class="cn-panel__title"><span>${esc(t('historyTitle'))}</span></h4>
            <div class="cn-history">${historyHtml}</div>
          </div>

          <div class="cn-panel">
            <h4 class="cn-panel__title"><span>${esc(t('playersTitle'))} (${room.players.length})</span></h4>
            <div class="cn-mini-players">${playersHtml}</div>
          </div>

          ${
            game.canSeeKey
              ? `
                <div class="cn-panel">
                  <h4 class="cn-panel__title"><span>${esc(t('keyLegend'))}</span></h4>
                  <div class="cn-legend">
                    <span><i style="background:var(--team-red);"></i>${esc(t('redTeam'))}</span>
                    <span><i style="background:var(--team-blue);"></i>${esc(t('blueTeam'))}</span>
                    <span><i style="background:#64748b;"></i>${esc(t('neutral'))}</span>
                    <span><i style="background:#f8fafc;"></i>${esc(t('assassin'))}</span>
                  </div>
                </div>
              `
              : ''
          }
        </aside>
      </div>
    `;

    // Defer binding until injected
    setTimeout(() => {
      const form = document.getElementById('cnClueForm');
      if (form) {
        pageEvent(form,'submit', (e) => {
          e.preventDefault();
          const word = document.getElementById('cnClueWord')?.value || '';
          const count = document.getElementById('cnClueCount')?.value || '1';
          handlers.onClue(word, count);
        });
      }

      const endTurnBtn = document.getElementById('cnEndTurnBtn');
      if (endTurnBtn) pageEvent(endTurnBtn,'click', handlers.onEndTurn);

      document.querySelectorAll('#cnBoard .cn-card:not(.is-clickable)').forEach(btn=>btn.onclick=null);
      document.querySelectorAll('#cnBoard .cn-card.is-clickable').forEach((btn) => {
        pageEvent(btn,'click', () => {
          const idx = Number.parseInt(btn.getAttribute('data-card-index'), 10);
          handlers.onReveal(idx);
        });
      });

      const copyBtn = document.getElementById('cnCopyCodeBtn');
      if (copyBtn) pageEvent(copyBtn,'click', () => handlers.onCopyCode(room.code));

      const leaveSide = document.getElementById('cnLeaveSideBtn');
      if (leaveSide) pageEvent(leaveSide,'click', handlers.onLeave);

      const leaveWin = document.getElementById('cnLeaveGameBtn');
      if (leaveWin) pageEvent(leaveWin,'click', handlers.onLeave);

      const newGameBtn = document.getElementById('cnNewGameBtn');
      if (newGameBtn) pageEvent(newGameBtn,'click', handlers.onNewGame);

      const backLobby = document.getElementById('cnBackLobbyBtn');
      if (backLobby) pageEvent(backLobby,'click', handlers.onReturnLobby);

      const backLobbySide = document.getElementById('cnBackLobbySideBtn');
      if (backLobbySide) pageEvent(backLobbySide,'click', handlers.onReturnLobby);

      const langToggle = document.getElementById('cnBoardLangToggle');
      if (langToggle) {
        langToggle.querySelectorAll('button').forEach((b) => {
          pageEvent(b,'click', () => {
            handlers.onChangeLanguage(b.getAttribute('data-blang'));
          });
        });
      }
    }, 0);

    return html;
  }

  window.HubCodenamesView = { render };
})();
