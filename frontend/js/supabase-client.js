(function () {
  'use strict';

  /**
   * Supabase Free Tier Backend Client
   * - Permanent Email/Password Auth OR Anonymous Guest Sign-In.
   * - PostgreSQL RPC functions enforce all rules, passwords, friends & secret keys.
   * - Realtime Presence tracks live online players inside rooms & friends list.
   * - Realtime Broadcast sends lightweight refresh pings & live friend invites.
   */
  let supabase = null;
  let user = null;
  let publicChannel = null;
  let roomChannel = null;
  let userChannel = null;
  let activeRoomCode = null;
  let connected = false;
  let onlinePresenceIds = new Set();
  let heartbeatTimer = null;
  const listeners = new Map();

  function emitLocal(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error('[HubBackend listener error]', event, err);
      }
    }
  }

  function on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
  }

  function isConfigured(url, key) {
    return (
      url &&
      key &&
      url.startsWith('http') &&
      !url.includes('YOUR_PROJECT_REF') &&
      !key.includes('YOUR_SUPABASE_')
    );
  }

  function applyPresenceOverlay(room) {
    if (!room || !Array.isArray(room.players)) return room;
    if (onlinePresenceIds.size === 0) return room;
    return Object.assign({}, room, {
      players: room.players.map((p) =>
        Object.assign({}, p, {
          connected: onlinePresenceIds.has(p.id) || p.id === room.youId,
        })
      ),
    });
  }

  async function ensureProfileFromAuthMetadata() {
    if (!supabase || !user) return null;
    const existing = await refreshProfile();
    if (existing) return existing;

    const meta = user.user_metadata || {};
    const username = String(meta.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return null;

    const { data, error } = await supabase.rpc('upsert_my_profile', {
      p_username: username,
      p_display_name: String(meta.display_name || username),
      p_avatar_emoji: String(meta.avatar_emoji || '🃏'),
      p_avatar_color: String(meta.avatar_color || '#f59e0b'),
      p_is_guest: false,
    });
    if (error) {
      console.error('[HubBackend profile creation]', error);
      return null;
    }
    if (data?.ok && data.profile) {
      window.HubState.state.profile = data.profile;
      window.HubState.setPlayerName(data.profile.displayName || data.profile.username);
      emitLocal('profile:updated', data.profile);
      return data.profile;
    }
    if (data && data.ok === false) {
      window.HubUI.toast(data.error || 'Could not finish creating your profile.', 'error', 6000);
    }
    return null;
  }

  async function refreshProfile() {
    if (!supabase || !user) return null;
    const { data, error } = await supabase.rpc('get_my_profile');
    if (error || !data?.ok) return null;
    if (data.profile) {
      window.HubState.state.profile = data.profile;
      window.HubState.setPlayerName(data.profile.displayName || data.profile.username || 'Player');
      emitLocal('profile:updated', data.profile);
    }
    return data.profile;
  }

  async function refreshFriends() {
    if (!supabase || !user) return { ok: false, error: 'Not signed in.' };
    const { data, error } = await supabase.rpc('get_friends_overview');
    if (error || !data?.ok) return { ok: false, error: error?.message || data?.error };
    window.HubState.state.friends = data.friends || [];
    window.HubState.state.incomingRequests = data.incoming || [];
    window.HubState.state.outgoingRequests = data.outgoing || [];
    window.HubState.state.invites = data.invites || [];
    emitLocal('friends:updated', data);
    return data;
  }

  async function updatePresence(status = 'online', roomCode = null) {
    if (!supabase || !user) return;
    try {
      await supabase.rpc('update_my_presence', {
        p_status: status,
        p_room_code: roomCode,
      });
    } catch {
      // Non-fatal
    }
  }

  async function refreshPublicRooms() {
    if (!supabase) return { ok: false, error: 'Supabase not connected.' };
    const { data, error } = await supabase.rpc('list_public_rooms');
    if (error) return { ok: false, error: error.message };
    const rooms = Array.isArray(data) ? data : [];
    emitLocal('rooms:public_list', {
      rooms,
      onlineCount: publicChannel ? Object.keys(publicChannel.presenceState()).length : 0,
    });
    return { ok: true, rooms };
  }

  async function broadcastPublicChange() {
    if (!publicChannel) return;
    try {
      await publicChannel.send({ type: 'broadcast', event: 'public_rooms_changed', payload: { ts: Date.now() } });
    } catch {
      // Non-fatal
    }
  }

  async function broadcastRoomChange(eventName = 'state_updated', payload = {}) {
    if (!roomChannel) return;
    try {
      await roomChannel.send({ type: 'broadcast', event: eventName, payload });
    } catch {
      // Non-fatal
    }
  }

  async function pingUserChannel(targetUserId, eventName, payload = {}) {
    if (!supabase || !targetUserId) return;
    try {
      const tmp = supabase.channel(`user:${targetUserId}`);
      tmp.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await tmp.send({ type: 'broadcast', event: eventName, payload });
          setTimeout(() => supabase.removeChannel(tmp), 400);
        }
      });
    } catch {
      // Non-fatal
    }
  }

  async function subscribeUserChannel() {
    if (!supabase || !user) return;
    if (userChannel) {
      try {
        await supabase.removeChannel(userChannel);
      } catch {
        // Ignore
      }
    }
    const ch = supabase.channel(`user:${user.id}`, {
      config: { broadcast: { self: false } },
    });
    ch.on('broadcast', { event: 'friend_update' }, () => {
      refreshFriends();
    });
    ch.on('broadcast', { event: 'game_invite' }, (msg) => {
      refreshFriends();
      emitLocal('invite:received', msg?.payload || {});
    });
    ch.subscribe();
    userChannel = ch;
  }

  let lastCheck=0;
  setInterval(async()=>{
    const r=window.HubState?.state?.currentRoom;
    if(!r||!r.expires||activeRoomCode!==r.code)return;
    const now=Date.now(),time=now+(r.offset||0);
    if(time>=Date.parse(r.expires)){
      if(now-lastCheck<5000)return;
      lastCheck=now;
      const result=await fetchAndEmitRoomState(r.code);
      if(activeRoomCode!==r.code||result?.error!=='Room not found.')return;
      emitLocal('room:expired');await leaveRoomChannel();await refreshPublicRooms();return;
    }
    if(r.gameId==='mafia' && now-lastCheck>15000){
      lastCheck=now;await fetchAndEmitRoomState(r.code);
    }
  },1000);
  async function fetchAndEmitRoomState(code) {
    if (!supabase || !code) return null;
    const { data, error } = await supabase.rpc('get_room_state', { p_room_code: code });
    if (error || !data || !data.ok) {
      return data || { ok: false, error: error?.message || 'Failed to load room.' };
    }
    data.room.offset=Date.parse(data.room.serverTime)-Date.now();
    const enriched = applyPresenceOverlay(data.room);
    const prev=window.HubState.state.currentRoom;
    if(enriched.status==='ended' && (prev?.code!==code||prev?.status!=='ended'))refreshProfile().catch(console.warn);
    emitLocal('room:state', enriched);
    return { ok: true, room: enriched };
  }

  async function leaveRoomChannel() {
    if (roomChannel && supabase) {
      try {
        await roomChannel.untrack();
        await supabase.removeChannel(roomChannel);
      } catch {
        // Ignore
      }
    }
    roomChannel = null;
    activeRoomCode = null;
    onlinePresenceIds = new Set();
  }

  async function joinRoomChannel(code) {
    if (!supabase || !code) return;
    if (activeRoomCode === code && roomChannel) return;
    await leaveRoomChannel();

    activeRoomCode = code;
    const channel = supabase.channel(`room:${code}`, {
      config: {
        presence: { key: user ? user.id : 'anon' },
        broadcast: { self: false },
      },
    });

    channel.on('presence', { event: 'sync' }, () => {
      const st = channel.presenceState();
      onlinePresenceIds = new Set(Object.keys(st));
      if (window.HubState?.state?.currentRoom && window.HubState.state.currentRoom.code === code) {
        emitLocal('room:state', applyPresenceOverlay(window.HubState.state.currentRoom));
      }
    });

    channel.on('broadcast', { event: 'state_updated' }, () => {
      fetchAndEmitRoomState(code);
    });

    channel.on('broadcast', { event: 'kicked' }, async (msg) => {
      if (msg?.payload?.targetId && user && msg.payload.targetId === user.id) {
        await leaveRoomChannel();
        window.HubState.clearSession();
        updatePresence('online', null);
        emitLocal('room:kicked', { code });
      }
    });

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED' && user) {
        await channel.track({
          userId: user.id,
          name: window.HubState?.state?.playerName || 'Player',
          onlineAt: Date.now(),
        });
      }
    });

    roomChannel = channel;
  }

  async function subscribePublicChannel() {
    if (!supabase) return;
    if (publicChannel) {
      try {
        await supabase.removeChannel(publicChannel);
      } catch {
        // Ignore
      }
    }

    const ch = supabase.channel('public_rooms', {
      config: {
        presence: { key: user ? user.id : `guest_${Math.random().toString(36).slice(2, 8)}` },
        broadcast: { self: false },
      },
    });

    ch.on('presence', { event: 'sync' }, () => {
      const count = Object.keys(ch.presenceState()).length;
      emitLocal('rooms:public_list', {
        rooms: window.HubState?.state?.publicRooms || [],
        onlineCount: count,
      });
    });

    ch.on('broadcast', { event: 'public_rooms_changed' }, () => {
      refreshPublicRooms();
    });

    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        connected = true;
        emitLocal('status', 'online');
        await ch.track({ onlineAt: Date.now() });
        await refreshPublicRooms();
        await refreshProfile();
        await refreshFriends();
        await updatePresence(activeRoomCode ? 'in_lobby' : 'online', activeRoomCode);

        // Keep presence fresh on the free tier (every 90s)
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          const room = window.HubState?.state?.currentRoom;
          const pStatus = room ? (room.status === 'playing' ? 'in_game' : 'in_lobby') : 'online';
          updatePresence(pStatus, room ? room.code : null);
        }, 90000);

        const saved = window.HubState.getSession();
        if (saved && saved.code) {
          const res = await fetchAndEmitRoomState(saved.code);
          if (res && res.ok && res.room) {
            await joinRoomChannel(saved.code);
            emitLocal('room:reconnected', res.room);
          } else {
            window.HubState.clearSession();
          }
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        connected = false;
        emitLocal('status', 'offline');
      }
    });

    publicChannel = ch;
  }

  async function initSession() {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData && sessionData.session && sessionData.session.user) {
      user = sessionData.session.user;
    } else {
      // Email-only mode: do not attempt anonymous sign-in when it is disabled.
      // The player can register or sign in through the authentication modal.
      user = null;
      emitLocal('status', 'offline');
      return true;
    }
    await subscribeUserChannel();
    await subscribePublicChannel();
    // Complete a profile created from signup metadata after email confirmation.
    await ensureProfileFromAuthMetadata();
    return true;
  }

  async function connect() {
    connected = false;
    await leaveRoomChannel();
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }

    const url = window.HubState.getServerUrl();
    const anonKey = window.HUB_CONFIG?.SUPABASE_ANON_KEY || '';

    if (!isConfigured(url, anonKey)) {
      emitLocal('status', 'offline');
      return;
    }

    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      emitLocal('status', 'offline');
      window.HubUI.toast('Supabase client failed to load. Check internet connection.', 'error', 5000);
      return;
    }

    emitLocal('status', 'connecting');
    supabase = window.supabase.createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
      realtime: { params: { eventsPerSecond: 10 } },
    });

    try {
      await initSession();
    } catch (err) {
      console.error('[HubBackend connect error]', err);
      emitLocal('status', 'offline');
    }
  }

  async function request(action, payload = {}) {
    if (!supabase) {
      return {
        ok: false,
        error: 'Not connected to Supabase yet. Add your SUPABASE_URL & SUPABASE_ANON_KEY in config.js.',
      };
    }

    try {
      switch (action) {
        // ---- Auth & Profile ----
        case 'auth:register': {
          const email = String(payload.email || '').trim().toLowerCase();
          const password = String(payload.password || '');
          const username = String(payload.username || '').trim().toLowerCase();
          if (!/^[a-z0-9_]{3,20}$/.test(username)) {
            return { ok: false, error: 'Username must be 3–20 characters (letters, numbers, underscore).' };
          }
          const redirectTo = `${window.location.origin}${window.location.pathname}`;
          const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: redirectTo,
              data: {
                username,
                display_name: String(payload.displayName || username),
                avatar_emoji: payload.avatarEmoji || '🃏',
                avatar_color: payload.avatarColor || '#f59e0b',
              },
            },
          });
          if (error) return { ok: false, error: error.message };
          if (data.session && data.user) {
            user = data.user;
            const prof = await supabase.rpc('upsert_my_profile', {
              p_username: username,
              p_display_name: payload.displayName || username,
              p_avatar_emoji: payload.avatarEmoji || '🃏',
              p_avatar_color: payload.avatarColor || '#f59e0b',
              p_is_guest: false,
            });
            if (prof.data && !prof.data.ok) return prof.data;
            await subscribeUserChannel();
            await subscribePublicChannel();
            return { ok: true, profile: prof.data?.profile || null, needsConfirmation: false };
          }
          return { ok: true, needsConfirmation: true };
        }

        case 'auth:login': {
          const email = String(payload.email || '').trim().toLowerCase();
          const password = String(payload.password || '');
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          if (error) return { ok: false, error: error.message };
          user = data.user;
          await subscribeUserChannel();
          await subscribePublicChannel();
          const prof = await ensureProfileFromAuthMetadata();
          return { ok: true, profile: prof };
        }

        case 'auth:delete-account': {
          if (!user) return { ok: false, error: 'You must be signed in to delete your account.' };
          const { data, error } = await supabase.functions.invoke('delete-account', { body: { confirm: true } });
          if (error) return { ok: false, error: error.message || 'Could not delete account. Deploy the delete-account Edge Function first.' };
          if (!data?.ok) return { ok: false, error: data?.error || 'Account deletion was not completed.' };
          await supabase.auth.signOut();
          window.HubState.clearSession();
          window.HubState.state.profile = null;
          window.HubState.state.friends = [];
          window.HubState.state.incomingRequests = [];
          window.HubState.state.outgoingRequests = [];
          window.HubState.state.invites = [];
          window.HubState.state.currentRoom = null;
          user = null;
          await initSession();
          return { ok: true };
        }

        case 'auth:logout': {
          await updatePresence('offline', null);
          await leaveRoomChannel();
          await supabase.auth.signOut();
          window.HubState.clearSession();
          window.HubState.state.profile = null;
          window.HubState.state.friends = [];
          window.HubState.state.incomingRequests = [];
          window.HubState.state.outgoingRequests = [];
          window.HubState.state.invites = [];
          window.HubState.state.currentRoom = null;
          user = null;
          await initSession();
          return { ok: true };
        }

        case 'profile:get': {
          const p = await refreshProfile();
          return { ok: true, profile: p };
        }

        case 'profile:update': {
          const { data, error } = await supabase.rpc('upsert_my_profile', {
            p_username: payload.username ?? null,
            p_display_name: payload.displayName ?? null,
            p_avatar_emoji: payload.avatarEmoji ?? null,
            p_avatar_color: payload.avatarColor ?? null,
            p_is_guest: window.HubState.state.profile ? window.HubState.state.profile.isGuest : true,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          window.HubState.state.profile = data.profile;
          window.HubState.setPlayerName(data.profile.displayName || window.HubState.state.playerName);
          emitLocal('profile:updated', data.profile);
          return data;
        }

        // ---- Friends & Invites ----
        case 'friends:overview':
          return await refreshFriends();

        case 'friends:search': {
          const { data, error } = await supabase.rpc('search_players_by_username', {
            p_query: payload.query || '',
          });
          if (error) return { ok: false, error: error.message };
          return data;
        }

        case 'friends:add': {
          const { data, error } = await supabase.rpc('send_friend_request', {
            p_target_user_id: payload.targetUserId,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await pingUserChannel(payload.targetUserId, 'friend_update');
          await refreshFriends();
          return data;
        }

        case 'friends:respond': {
          const { data, error } = await supabase.rpc('respond_friend_request', {
            p_friendship_id: payload.friendshipId,
            p_action: payload.action,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          if (payload.otherUserId) await pingUserChannel(payload.otherUserId, 'friend_update');
          await refreshFriends();
          return data;
        }

        case 'friends:remove': {
          const { data, error } = await supabase.rpc('remove_friend', {
            p_friendship_id: payload.friendshipId,
          });
          if (error) return { ok: false, error: error.message };
          if (payload.otherUserId) await pingUserChannel(payload.otherUserId, 'friend_update');
          await refreshFriends();
          return data;
        }

        case 'invite:send': {
          const { data, error } = await supabase.rpc('send_game_invite', {
            p_to_user_id: payload.toUserId,
            p_room_code: payload.roomCode,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await pingUserChannel(payload.toUserId, 'game_invite', {
            roomCode: payload.roomCode,
            fromName: window.HubState.state.playerName,
          });
          return data;
        }

        case 'invite:dismiss': {
          const { data, error } = await supabase.rpc('dismiss_game_invite', {
            p_invite_id: payload.inviteId,
          });
          if (error) return { ok: false, error: error.message };
          await refreshFriends();
          return data;
        }

        case 'leaderboard:get': {
          const { data, error } = await supabase.rpc('get_leaderboard', {
            p_game_id: payload.gameId || 'codenames',
          });
          if (error) return { ok: false, error: error.message };
          return { ok: true, rows: Array.isArray(data) ? data : [] };
        }

        // ---- Rooms & Game ----
        case 'rooms:list':
          return await refreshPublicRooms();

        case 'room:create': {
          const { data, error } = await supabase.rpc('create_room', {
            p_player_name: payload.playerName,
            p_room_name: payload.roomName,
            p_game_id: payload.gameId || 'codenames',
            p_is_public: Boolean(payload.isPublic),
            p_language: payload.language || 'bilingual',
            p_max_players: payload.maxPlayers || 12,
            p_password: payload.password || null,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await joinRoomChannel(data.room.code);
          await updatePresence('in_lobby', data.room.code);
          if (data.room.isPublic) await broadcastPublicChange();
          return { ok: true, room: applyPresenceOverlay(data.room), reconnectToken: user?.id };
        }

        case 'room:join': {
          const { data, error } = await supabase.rpc('join_room', {
            p_code: payload.code,
            p_player_name: payload.playerName,
            p_password: payload.password || null,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await joinRoomChannel(data.room.code);
          await updatePresence(data.room.status === 'playing' ? 'in_game' : 'in_lobby', data.room.code);
          await broadcastRoomChange('state_updated');
          if (data.room.isPublic) await broadcastPublicChange();
          return { ok: true, room: applyPresenceOverlay(data.room), reconnectToken: user?.id };
        }

        case 'room:quick_play': {
          const { data, error } = await supabase.rpc('quick_play', {
            p_player_name: payload.playerName,
            p_language: payload.language || 'bilingual',
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await joinRoomChannel(data.room.code);
          await updatePresence('in_lobby', data.room.code);
          await broadcastRoomChange('state_updated');
          await broadcastPublicChange();
          return { ok: true, room: applyPresenceOverlay(data.room), reconnectToken: user?.id };
        }

        case 'room:leave': {
          const code = activeRoomCode || window.HubState?.state?.currentRoom?.code;
          if (code) {
            await supabase.rpc('leave_room', { p_room_code: code });
            await broadcastRoomChange('state_updated');
            await broadcastPublicChange();
          }
          await leaveRoomChannel();
          await updatePresence('online', null);
          return { ok: true };
        }

        case 'room:select': {
          const code = activeRoomCode || window.HubState?.state?.currentRoom?.code;
          const { data, error } = await supabase.rpc('update_player_selection', {
            p_room_code: code,
            p_team: payload.team ?? null,
            p_role: payload.role ?? null,
            p_ready: payload.ready ?? null,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await fetchAndEmitRoomState(code);
          await broadcastRoomChange('state_updated');
          return { ok: true };
        }

        case 'room:settings': {
          const code = activeRoomCode || window.HubState?.state?.currentRoom?.code;
          const { data, error } = await supabase.rpc('update_room_settings', {
            p_room_code: code,
            p_language: payload.language ?? null,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await fetchAndEmitRoomState(code);
          await broadcastRoomChange('state_updated');
          await broadcastPublicChange();
          return { ok: true };
        }

        case 'room:kick': {
          const code = activeRoomCode || window.HubState?.state?.currentRoom?.code;
          const { data, error } = await supabase.rpc('kick_player', {
            p_room_code: code,
            p_target_user_id: payload.playerId,
          });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await broadcastRoomChange('kicked', { targetId: payload.playerId });
          await fetchAndEmitRoomState(code);
          await broadcastRoomChange('state_updated');
          await broadcastPublicChange();
          return { ok: true };
        }

        case 'mafia': {
          const code=activeRoomCode||window.HubState.state.currentRoom.code;
          const {data,error}=await supabase.rpc('mafia_move',{p_code:code,p_action:payload.action,p_value:payload.value||'',p_rev:payload.rev||''});
          await fetchAndEmitRoomState(code);
          if(error)return {ok:false,error:error.message};
          if(data?.ok && (payload.action!=='choose'||window.HubState.state.currentRoom?.game?.rev!==payload.rev))await broadcastRoomChange('state_updated');
          if(payload.action==='start'||window.HubState.state.currentRoom?.status==='ended')await broadcastPublicChange();
          return data;
        }
        case 'pop': {
          const code=activeRoomCode || window.HubState.state.currentRoom.code;
          const {data,error}=await supabase.rpc('pop_move',{p_code:code,p_action:payload.action,p_value:payload.value||'',p_rev:payload.rev||''});
          await fetchAndEmitRoomState(code);
          if(error) return {ok:false,error:error.message};
          if(payload.action==='start') await updatePresence('in_game',code);
          await broadcastRoomChange('state_updated');
          if(payload.action==='start'||window.HubState.state.currentRoom?.status==='ended') await broadcastPublicChange();
          return data;
        }
        case 'game:start': {
          const code = activeRoomCode || window.HubState?.state?.currentRoom?.code;
          const { data, error } = await supabase.rpc('start_codenames_game', { p_room_code: code });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await updatePresence('in_game', code);
          await fetchAndEmitRoomState(code);
          await broadcastRoomChange('state_updated');
          await broadcastPublicChange();
          return { ok: true };
        }

        case 'game:return_lobby': {
          const code = activeRoomCode || window.HubState?.state?.currentRoom?.code;
          const { data, error } = await supabase.rpc('return_to_lobby', { p_room_code: code });
          if (error) return { ok: false, error: error.message };
          if (!data?.ok) return data;
          await updatePresence('in_lobby', code);
          await fetchAndEmitRoomState(code);
          await broadcastRoomChange('state_updated');
          await broadcastPublicChange();
          return { ok: true };
        }

        case 'game:action': {
          const code = activeRoomCode || window.HubState?.state?.currentRoom?.code;
          let res;
          if (payload.action === 'submit_clue') {
            res = await supabase.rpc('submit_clue', {
              p_room_code: code,
              p_word: payload.data?.word,
              p_count: String(payload.data?.count),
            });
          } else if (payload.action === 'reveal_card') {
            res = await supabase.rpc('reveal_card', {
              p_room_code: code,
              p_card_index: payload.data?.cardIndex,
            });
          } else if (payload.action === 'end_turn') {
            res = await supabase.rpc('end_turn', { p_room_code: code });
          } else {
            return { ok: false, error: `Unknown game action: ${payload.action}` };
          }
          if (res.error) return { ok: false, error: res.error.message };
          if (!res.data?.ok) return res.data;
          await fetchAndEmitRoomState(code);
          await broadcastRoomChange('state_updated');
          if (res.data?.outcome === 'assassin' || res.data?.outcome === 'correct' || res.data?.outcome === 'correct_turn_end') {
            refreshProfile();
          }
          return { ok: true, outcome: res.data?.outcome || null };
        }

        default:
          return { ok: false, error: `Unsupported action: ${action}` };
      }
    } catch (err) {
      console.error('[HubBackend request error]', action, err);
      return { ok: false, error: err?.message || 'Unexpected error.' };
    }
  }

  window.HubSocket = {
    connect,
    on,
    request,
    isConnected: () => connected,
  };
})();
