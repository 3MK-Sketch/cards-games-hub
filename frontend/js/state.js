(function () {
  'use strict';

  const KEYS = {
    playerName: 'cgh_player_name',
    serverUrl: 'cgh_server_url_override',
    soundEnabled: 'cgh_sound_enabled',
    session: 'cgh_active_session',
  };

  function generateDefaultName() {
    const num = Math.floor(100 + Math.random() * 899);
    return `Player${num}`;
  }

  const state = {
    route: 'home', // 'home' | 'play' | 'games' | 'rooms' | 'friends' | 'leaderboard' | 'settings' | 'lobby' | 'game'
    connectionStatus: 'connecting', // 'connecting' | 'online' | 'offline' | 'reconnecting'
    onlineCount: 0,
    playerName: localStorage.getItem(KEYS.playerName) || generateDefaultName(),
    soundEnabled: localStorage.getItem(KEYS.soundEnabled) !== 'false',
    publicRooms: [],
    currentRoom: null,
    lastKnownGameHistoryLen: 0,
    profile: null,
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    invites: [],
    searchResults: null,
    leaderboard: [],
  };

  function setPlayerName(name) {
    const cleaned = String(name || '').replace(/[<>]/g, '').trim().slice(0, 24);
    if (!cleaned) return state.playerName;
    state.playerName = cleaned;
    localStorage.setItem(KEYS.playerName, cleaned);
    return cleaned;
  }

  function getServerUrl() {
    const override = localStorage.getItem(KEYS.serverUrl);
    if (override && override.trim()) return override.trim().replace(/\/+$/, '');
    return (window.HUB_CONFIG?.SUPABASE_URL || '').replace(/\/+$/, '');
  }

  function setServerUrlOverride(url) {
    const cleaned = String(url || '').trim().replace(/\/+$/, '');
    if (!cleaned) {
      localStorage.removeItem(KEYS.serverUrl);
    } else {
      localStorage.setItem(KEYS.serverUrl, cleaned);
    }
    return getServerUrl();
  }

  function setSoundEnabled(enabled) {
    state.soundEnabled = Boolean(enabled);
    localStorage.setItem(KEYS.soundEnabled, state.soundEnabled ? 'true' : 'false');
  }

  function saveSession(code, reconnectToken) {
    if (!code || !reconnectToken) return;
    localStorage.setItem(KEYS.session, JSON.stringify({ code, reconnectToken, savedAt: Date.now() }));
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(KEYS.session);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed.code || !parsed.reconnectToken) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function clearSession() {
    localStorage.removeItem(KEYS.session);
  }

  window.HubState = {
    state,
    setPlayerName,
    getServerUrl,
    setServerUrlOverride,
    setSoundEnabled,
    saveSession,
    getSession,
    clearSession,
  };
})();
