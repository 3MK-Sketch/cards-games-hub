-- =============================================================================
-- Cards Games Hub — 003 Server-Authoritative PostgreSQL RPC Functions
-- All game logic, password checks, team validation, and Spymaster secret key
-- isolation run securely inside PostgreSQL (SECURITY DEFINER).
-- =============================================================================

-- Helper: sanitize display/room text
create or replace function public.clean_text(p_text text, p_max integer, p_fallback text)
returns text
language sql
immutable
as $$
  select coalesce(
    nullif(left(btrim(regexp_replace(coalesce(p_text, ''), '[<>[:cntrl:]]', '', 'g')), p_max), ''),
    p_fallback
  );
$$;

-- Helper: generate unique 6-char room code (no ambiguous 0/O/1/I/L)
create or replace function public.generate_room_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  candidate text;
  i integer;
  rnd integer;
  attempts integer := 0;
begin
  loop
    attempts := attempts + 1;
    candidate := '';
    for i in 1..6 loop
      rnd := (floor(random() * length(alphabet))::integer) + 1;
      candidate := candidate || substr(alphabet, rnd, 1);
    end loop;
    if not exists (select 1 from public.rooms where code = candidate) or attempts > 40 then
      return candidate;
    end if;
  end loop;
end;
$$;

-- Helper: avatar color from index
create or replace function public.pick_avatar_color(p_index integer)
returns text
language sql
immutable
as $$
  select (array[
    '#e11d48', '#2563eb', '#d97706', '#059669',
    '#7c3aed', '#0891b2', '#db2777', '#65a30d',
    '#ea580c', '#4f46e5'
  ])[((abs(p_index) % 10) + 1)];
$$;

-- Helper: cleanup stale/abandoned rooms (free-tier DB hygiene)
create or replace function public.cleanup_abandoned_rooms()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer := 0;
begin
  delete from public.rooms r
  where
    r.last_activity_at < now() - interval '2 hours'
    or not exists (select 1 from public.room_players rp where rp.room_id = r.id);
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

-- =============================================================================
-- 1. List Public Rooms (never returns password_hash or private rooms)
-- =============================================================================
create or replace function public.list_public_rooms()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(jsonb_agg(item order by sort_priority asc, created_at desc), '[]'::jsonb)
  from (
    select
      case when r.status = 'lobby' then 0 else 1 end as sort_priority,
      r.created_at,
      jsonb_build_object(
        'code', r.code,
        'name', r.name,
        'gameId', r.game_id,
        'status', r.status,
        'language', r.language,
        'hasPassword', (r.password_hash is not null),
        'playerCount', (select count(*)::int from public.room_players rp where rp.room_id = r.id),
        'maxPlayers', r.max_players,
        'hostName', coalesce((select rp.display_name from public.room_players rp where rp.room_id = r.id and rp.user_id = r.host_id), 'Host'),
        'createdAt', r.created_at
      ) as item
    from public.rooms r
    where r.is_public = true
      and r.last_activity_at > now() - interval '2 hours'
      and exists (select 1 from public.room_players rp where rp.room_id = r.id)
    limit 50
  ) sub;
$$;

-- =============================================================================
-- 2. Get Role-Filtered Room State (Secret key stripped for Operatives!)
-- =============================================================================
create or replace function public.get_room_state(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
  v_me public.room_players%rowtype;
  v_game public.games%rowtype;
  v_secret public.game_secrets%rowtype;
  v_players jsonb;
  v_game_json jsonb := null;
  v_can_see_key boolean := false;
  v_cards jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  select * into v_room from public.rooms where code = v_code;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Room not found.');
  end if;

  select * into v_me from public.room_players where room_id = v_room.id and user_id = v_uid;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'You are not a member of this room.');
  end if;

  update public.room_players set last_seen_at = now() where room_id = v_room.id and user_id = v_uid;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', rp.user_id,
      'name', rp.display_name,
      'avatarColor', rp.avatar_color,
      'team', rp.team,
      'role', rp.role,
      'ready', rp.ready,
      'connected', true,
      'isHost', (rp.user_id = v_room.host_id)
    ) order by rp.joined_at asc
  ), '[]'::jsonb)
  into v_players
  from public.room_players rp
  where rp.room_id = v_room.id;

  select * into v_game from public.games where room_id = v_room.id;
  if found then
    v_can_see_key := (v_game.phase = 'ended') or (v_me.role = 'spymaster');

    if v_can_see_key then
      select * into v_secret from public.game_secrets where room_id = v_room.id;
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'index', (c->>'index')::int,
          'en', c->>'en',
          'ar', c->>'ar',
          'revealed', (c->>'revealed')::boolean,
          'color', v_secret.secret_colors[((c->>'index')::int + 1)],
          'revealedBy', c->'revealedBy'
        ) order by (c->>'index')::int
      ), '[]'::jsonb)
      into v_cards
      from jsonb_array_elements(v_game.public_cards) as c;
    else
      v_cards := v_game.public_cards; -- unrevealed colors are strictly NULL
    end if;

    v_game_json := jsonb_build_object(
      'gameId', v_game.game_id,
      'language', v_room.language,
      'startingTeam', v_game.starting_team,
      'turn', v_game.turn,
      'phase', v_game.phase,
      'currentClue', v_game.current_clue,
      'guessesLeft', v_game.guesses_left,
      'guessesMadeThisTurn', v_game.guesses_made,
      'remaining', jsonb_build_object('red', v_game.remaining_red, 'blue', v_game.remaining_blue),
      'winner', v_game.winner,
      'winReason', v_game.win_reason,
      'startedAt', v_game.started_at,
      'endedAt', v_game.ended_at,
      'canSeeKey', v_can_see_key,
      'cards', v_cards,
      'history', v_game.history
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'room', jsonb_build_object(
      'code', v_room.code,
      'name', v_room.name,
      'gameId', v_room.game_id,
      'isPublic', v_room.is_public,
      'hasPassword', (v_room.password_hash is not null),
      'maxPlayers', v_room.max_players,
      'hostId', v_room.host_id,
      'status', v_room.status,
      'settings', jsonb_build_object('language', v_room.language),
      'youId', v_uid,
      'players', v_players,
      'game', v_game_json
    )
  );
end;
$$;

-- =============================================================================
-- 3. Create Room
-- =============================================================================
create or replace function public.create_room(
  p_player_name text,
  p_room_name text default null,
  p_game_id text default 'codenames',
  p_is_public boolean default true,
  p_language text default 'bilingual',
  p_max_players integer default 12,
  p_password text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := public.clean_text(p_player_name, 24, 'Player');
  v_room_name text := public.clean_text(p_room_name, 36, v_name || '''s Table');
  v_lang text := case when p_language in ('en', 'ar', 'bilingual') then p_language else 'bilingual' end;
  v_max integer := greatest(4, least(coalesce(p_max_players, 12), 16));
  v_pw text := nullif(btrim(coalesce(p_password, '')), '');
  v_pw_hash text := null;
  v_code text;
  v_room_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  if p_game_id <> 'codenames' then
    return jsonb_build_object('ok', false, 'error', 'Selected game is not yet playable.');
  end if;

  -- Opportunistic free-tier cleanup
  perform public.cleanup_abandoned_rooms();

  -- Remove player from any prior rooms
  delete from public.room_players where user_id = v_uid;

  if v_pw is not null then
    v_pw_hash := crypt(left(v_pw, 32), gen_salt('bf'));
  end if;

  v_code := public.generate_room_code();

  insert into public.rooms (code, name, game_id, is_public, password_hash, max_players, host_id, status, language)
  values (v_code, v_room_name, 'codenames', coalesce(p_is_public, true), v_pw_hash, v_max, v_uid, 'lobby', v_lang)
  returning id into v_room_id;

  insert into public.room_players (room_id, user_id, display_name, avatar_color, team, role, ready)
  values (v_room_id, v_uid, v_name, public.pick_avatar_color(0), 'red', 'spymaster', true);

  return public.get_room_state(v_code);
end;
$$;

-- =============================================================================
-- 4. Join Room (supports public & private rooms with password validation)
-- =============================================================================
create or replace function public.join_room(
  p_code text,
  p_player_name text,
  p_password text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_name text := public.clean_text(p_player_name, 24, 'Player');
  v_room public.rooms%rowtype;
  v_count integer;
  v_red integer;
  v_blue integer;
  v_team text;
  v_has_spy boolean;
  v_role text;
  v_pw text := btrim(coalesce(p_password, ''));
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  if v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'Please enter a valid room code.');
  end if;

  select * into v_room from public.rooms where code = v_code;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Room not found. Check the code and try again.');
  end if;

  -- Allow already-joined member to seamlessly rejoin / reconnect even mid-game!
  if exists (select 1 from public.room_players where room_id = v_room.id and user_id = v_uid) then
    update public.room_players set display_name = v_name, last_seen_at = now()
    where room_id = v_room.id and user_id = v_uid;
    update public.rooms set last_activity_at = now() where id = v_room.id;
    return public.get_room_state(v_code);
  end if;

  if v_room.status = 'playing' then
    return jsonb_build_object('ok', false, 'error', 'This match has already started.');
  end if;

  select count(*)::int into v_count from public.room_players where room_id = v_room.id;
  if v_count >= v_room.max_players then
    return jsonb_build_object('ok', false, 'error', 'This room is full.');
  end if;

  if v_room.password_hash is not null then
    if v_pw = '' then
      return jsonb_build_object('ok', false, 'error', 'PASSWORD_REQUIRED', 'requiresPassword', true);
    end if;
    if crypt(v_pw, v_room.password_hash) <> v_room.password_hash then
      return jsonb_build_object('ok', false, 'error', 'Incorrect room password.');
    end if;
  end if;

  -- Leave any other room first
  delete from public.room_players where user_id = v_uid and room_id <> v_room.id;

  select count(*)::int into v_red from public.room_players where room_id = v_room.id and team = 'red';
  select count(*)::int into v_blue from public.room_players where room_id = v_room.id and team = 'blue';
  v_team := case when v_red <= v_blue then 'red' else 'blue' end;

  select exists (
    select 1 from public.room_players where room_id = v_room.id and team = v_team and role = 'spymaster'
  ) into v_has_spy;
  v_role := case when v_has_spy then 'operative' else 'spymaster' end;

  insert into public.room_players (room_id, user_id, display_name, avatar_color, team, role, ready)
  values (v_room.id, v_uid, v_name, public.pick_avatar_color(v_count), v_team, v_role, false);

  update public.rooms set last_activity_at = now() where id = v_room.id;
  return public.get_room_state(v_code);
end;
$$;

-- =============================================================================
-- 5. Quick Play (join open public room or create one)
-- =============================================================================
create or replace function public.quick_play(
  p_player_name text,
  p_language text default 'bilingual'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  select r.code into v_code
  from public.rooms r
  where r.is_public = true
    and r.password_hash is null
    and r.status = 'lobby'
    and r.game_id = 'codenames'
    and (select count(*)::int from public.room_players rp where rp.room_id = r.id) < r.max_players
    and r.last_activity_at > now() - interval '1 hour'
  order by r.created_at asc
  limit 1;

  if v_code is not null then
    return public.join_room(v_code, p_player_name, null);
  end if;

  return public.create_room(p_player_name, null, 'codenames', true, p_language, 12, null);
end;
$$;

-- =============================================================================
-- 6. Leave Room (transfers host or deletes empty room)
-- =============================================================================
create or replace function public.leave_room(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
  v_next_host uuid;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then
    return jsonb_build_object('ok', true);
  end if;

  delete from public.room_players where room_id = v_room.id and user_id = v_uid;

  select user_id into v_next_host
  from public.room_players
  where room_id = v_room.id
  order by joined_at asc
  limit 1;

  if v_next_host is null then
    delete from public.rooms where id = v_room.id;
  else
    if v_room.host_id = v_uid then
      update public.rooms set host_id = v_next_host, last_activity_at = now() where id = v_room.id;
    else
      update public.rooms set last_activity_at = now() where id = v_room.id;
    end if;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- =============================================================================
-- 7. Update Team / Role / Ready Status
-- =============================================================================
create or replace function public.update_player_selection(
  p_room_code text,
  p_team text default null,
  p_role text default null,
  p_ready boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
  v_me public.room_players%rowtype;
  v_new_team text;
  v_new_role text;
  v_conflict_name text;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;
  if v_room.status = 'playing' then return jsonb_build_object('ok', false, 'error', 'Cannot change team/role during an active match.'); end if;

  select * into v_me from public.room_players where room_id = v_room.id and user_id = v_uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'You are not in this room.'); end if;

  v_new_team := coalesce(case when p_team in ('red', 'blue') then p_team else null end, v_me.team);
  v_new_role := coalesce(case when p_role in ('spymaster', 'operative') then p_role else null end, v_me.role);

  if v_new_role = 'spymaster' then
    select display_name into v_conflict_name
    from public.room_players
    where room_id = v_room.id and user_id <> v_uid and team = v_new_team and role = 'spymaster'
    limit 1;
    if v_conflict_name is not null then
      if p_role = 'spymaster' then
        return jsonb_build_object('ok', false, 'error', v_conflict_name || ' is already the Spymaster for this team.');
      else
        v_new_role := 'operative';
      end if;
    end if;
  end if;

  update public.room_players
  set team = v_new_team,
      role = v_new_role,
      ready = coalesce(p_ready, ready),
      last_seen_at = now()
  where room_id = v_room.id and user_id = v_uid;

  update public.rooms set last_activity_at = now() where id = v_room.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- =============================================================================
-- 8. Update Room Settings (Host only)
-- =============================================================================
create or replace function public.update_room_settings(
  p_room_code text,
  p_language text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;
  if v_room.host_id <> v_uid then return jsonb_build_object('ok', false, 'error', 'Only the host can change room settings.'); end if;

  if p_language in ('en', 'ar', 'bilingual') then
    update public.rooms set language = p_language, last_activity_at = now() where id = v_room.id;
    update public.games set language = p_language where room_id = v_room.id;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- =============================================================================
-- 9. Kick Player (Host only)
-- =============================================================================
create or replace function public.kick_player(p_room_code text, p_target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;
  if v_room.host_id <> v_uid then return jsonb_build_object('ok', false, 'error', 'Only the host can kick players.'); end if;
  if p_target_user_id = v_uid then return jsonb_build_object('ok', false, 'error', 'You cannot kick yourself.'); end if;

  delete from public.room_players where room_id = v_room.id and user_id = p_target_user_id;
  update public.rooms set last_activity_at = now() where id = v_room.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- =============================================================================
-- 10. Start Codenames Game (Host only; writes secret key to game_secrets)
-- =============================================================================
create or replace function public.start_codenames_game(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
  v_red_spy integer;
  v_red_ops integer;
  v_blue_spy integer;
  v_blue_ops integer;
  v_start text;
  v_other text;
  v_colors text[];
  v_word_ids integer[];
  v_public_cards jsonb;
  v_history jsonb;
  v_fresh_count integer;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;
  if v_room.host_id <> v_uid then return jsonb_build_object('ok', false, 'error', 'Only the host can start the game.'); end if;

  select count(*)::int into v_red_spy from public.room_players where room_id = v_room.id and team = 'red' and role = 'spymaster';
  select count(*)::int into v_red_ops from public.room_players where room_id = v_room.id and team = 'red' and role = 'operative';
  select count(*)::int into v_blue_spy from public.room_players where room_id = v_room.id and team = 'blue' and role = 'spymaster';
  select count(*)::int into v_blue_ops from public.room_players where room_id = v_room.id and team = 'blue' and role = 'operative';

  if v_red_spy <> 1 or v_blue_spy <> 1 then
    return jsonb_build_object('ok', false, 'error', 'Each team (Red & Blue) must have exactly 1 Spymaster.');
  end if;
  if v_red_ops < 1 or v_blue_ops < 1 then
    return jsonb_build_object('ok', false, 'error', 'Each team (Red & Blue) must have at least 1 Operative.');
  end if;

  v_start := case when random() < 0.5 then 'red' else 'blue' end;
  v_other := case when v_start = 'red' then 'blue' else 'red' end;

  -- Shuffle 9 starting + 8 opposing + 7 neutral + 1 assassin
  select array_agg(c order by random()) into v_colors
  from (
    select unnest(
      array_fill(v_start, array[9]) ||
      array_fill(v_other, array[8]) ||
      array_fill('neutral'::text, array[7]) ||
      array['assassin'::text]
    ) as c
  ) t;

  -- Pick 25 unique words avoiding previous board when enough fresh words exist
  select count(*)::int into v_fresh_count
  from public.words w
  where not (w.id = any(v_room.previous_word_ids));

  if v_fresh_count >= 25 then
    select array_agg(sub.id), jsonb_agg(
      jsonb_build_object(
        'index', sub.rn - 1,
        'wordId', sub.id,
        'en', sub.en,
        'ar', sub.ar,
        'revealed', false,
        'color', null,
        'revealedBy', null
      ) order by sub.rn
    )
    into v_word_ids, v_public_cards
    from (
      select w.id, w.en, w.ar, row_number() over () as rn
      from (
        select id, en, ar from public.words
        where not (id = any(v_room.previous_word_ids))
        order by random()
        limit 25
      ) w
    ) sub;
  else
    select array_agg(sub.id), jsonb_agg(
      jsonb_build_object(
        'index', sub.rn - 1,
        'wordId', sub.id,
        'en', sub.en,
        'ar', sub.ar,
        'revealed', false,
        'color', null,
        'revealedBy', null
      ) order by sub.rn
    )
    into v_word_ids, v_public_cards
    from (
      select w.id, w.en, w.ar, row_number() over () as rn
      from (select id, en, ar from public.words order by random() limit 25) w
    ) sub;
  end if;

  v_history := jsonb_build_array(
    jsonb_build_object('id', 1, 'type', 'start', 'team', v_start, 'timestamp', (extract(epoch from now()) * 1000)::bigint)
  );

  insert into public.games (
    room_id, game_id, language, starting_team, turn, phase,
    current_clue, guesses_left, guesses_made, remaining_red, remaining_blue,
    winner, win_reason, public_cards, history, started_at, ended_at
  )
  values (
    v_room.id, 'codenames', v_room.language, v_start, v_start, 'clue',
    null, 0, 0,
    case when v_start = 'red' then 9 else 8 end,
    case when v_start = 'blue' then 9 else 8 end,
    null, null, v_public_cards, v_history, now(), null
  )
  on conflict (room_id) do update set
    language = excluded.language,
    starting_team = excluded.starting_team,
    turn = excluded.turn,
    phase = excluded.phase,
    current_clue = null,
    guesses_left = 0,
    guesses_made = 0,
    remaining_red = excluded.remaining_red,
    remaining_blue = excluded.remaining_blue,
    winner = null,
    win_reason = null,
    public_cards = excluded.public_cards,
    history = excluded.history,
    started_at = now(),
    ended_at = null;

  insert into public.game_secrets (room_id, secret_colors, word_ids, created_at)
  values (v_room.id, v_colors, v_word_ids, now())
  on conflict (room_id) do update set
    secret_colors = excluded.secret_colors,
    word_ids = excluded.word_ids,
    created_at = now();

  update public.rooms
  set status = 'playing', previous_word_ids = v_word_ids, last_activity_at = now()
  where id = v_room.id;

  return jsonb_build_object('ok', true);
end;
$$;

-- =============================================================================
-- 11. Submit Clue (Spymaster only, active team, clue phase)
-- =============================================================================
create or replace function public.submit_clue(
  p_room_code text,
  p_word text,
  p_count text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
  v_me public.room_players%rowtype;
  v_game public.games%rowtype;
  v_word text := btrim(regexp_replace(coalesce(p_word, ''), '[<>[:cntrl:]]', '', 'g'));
  v_is_unlimited boolean := (p_count in ('unlimited', '∞'));
  v_num integer;
  v_guesses_left integer;
  v_display text;
  v_matches_board boolean;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;

  select * into v_me from public.room_players where room_id = v_room.id and user_id = v_uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'You are not in this room.'); end if;

  select * into v_game from public.games where room_id = v_room.id for update;
  if not found or v_game.phase <> 'clue' then
    return jsonb_build_object('ok', false, 'error', 'Not currently accepting clues.');
  end if;
  if v_me.role <> 'spymaster' then
    return jsonb_build_object('ok', false, 'error', 'Only the Spymaster can give clues.');
  end if;
  if v_me.team <> v_game.turn then
    return jsonb_build_object('ok', false, 'error', 'It is not your team''s turn.');
  end if;
  if v_word = '' or v_word ~ '\s' then
    return jsonb_build_object('ok', false, 'error', 'Clue must be a single word with no spaces.');
  end if;
  v_word := left(v_word, 32);

  select exists (
    select 1 from jsonb_array_elements(v_game.public_cards) as c
    where (c->>'revealed')::boolean = false
      and (lower(c->>'en') = lower(v_word) or btrim(c->>'ar') = v_word)
  ) into v_matches_board;

  if v_matches_board then
    return jsonb_build_object('ok', false, 'error', 'Clue cannot match an unrevealed card on the board.');
  end if;

  if v_is_unlimited then
    v_num := -1;
    v_guesses_left := 25;
    v_display := '∞';
  else
    begin
      v_num := p_count::integer;
    exception when others then
      return jsonb_build_object('ok', false, 'error', 'Clue number must be between 0 and 9 (or ∞).');
    end;
    if v_num < 0 or v_num > 9 then
      return jsonb_build_object('ok', false, 'error', 'Clue number must be between 0 and 9 (or ∞).');
    end if;
    v_guesses_left := case when v_num = 0 then 25 else v_num + 1 end;
    v_display := v_num::text;
  end if;

  update public.games
  set phase = 'guess',
      current_clue = jsonb_build_object(
        'word', v_word,
        'count', v_num,
        'displayCount', v_display,
        'team', v_game.turn,
        'givenByName', v_me.display_name
      ),
      guesses_left = v_guesses_left,
      guesses_made = 0,
      history = v_game.history || jsonb_build_array(
        jsonb_build_object(
          'id', jsonb_array_length(v_game.history) + 1,
          'type', 'clue',
          'team', v_game.turn,
          'playerName', v_me.display_name,
          'word', v_word,
          'displayCount', v_display,
          'timestamp', (extract(epoch from now()) * 1000)::bigint
        )
      )
  where room_id = v_room.id;

  update public.rooms set last_activity_at = now() where id = v_room.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- =============================================================================
-- 12. Reveal Card (Operative only, active team, guess phase)
-- =============================================================================
create or replace function public.reveal_card(p_room_code text, p_card_index integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
  v_me public.room_players%rowtype;
  v_game public.games%rowtype;
  v_secret public.game_secrets%rowtype;
  v_card jsonb;
  v_color text;
  v_other text;
  v_new_cards jsonb;
  v_rem_red integer;
  v_rem_blue integer;
  v_guesses_left integer;
  v_guesses_made integer;
  v_turn text;
  v_phase text;
  v_winner text := null;
  v_win_reason text := null;
  v_history jsonb;
  v_outcome text;
  v_clue jsonb;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;

  select * into v_me from public.room_players where room_id = v_room.id and user_id = v_uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'You are not in this room.'); end if;

  select * into v_game from public.games where room_id = v_room.id for update;
  if not found or v_game.phase <> 'guess' then
    return jsonb_build_object('ok', false, 'error', 'A clue must be given before guessing.');
  end if;
  if v_me.role <> 'operative' then
    return jsonb_build_object('ok', false, 'error', 'Only Operatives can reveal cards.');
  end if;
  if v_me.team <> v_game.turn then
    return jsonb_build_object('ok', false, 'error', 'It is not your team''s turn.');
  end if;
  if p_card_index is null or p_card_index < 0 or p_card_index > 24 then
    return jsonb_build_object('ok', false, 'error', 'Invalid card selection.');
  end if;

  select c into v_card
  from jsonb_array_elements(v_game.public_cards) as c
  where (c->>'index')::int = p_card_index;

  if (v_card->>'revealed')::boolean = true then
    return jsonb_build_object('ok', false, 'error', 'That card is already revealed.');
  end if;

  select * into v_secret from public.game_secrets where room_id = v_room.id;
  v_color := v_secret.secret_colors[p_card_index + 1];
  v_other := case when v_me.team = 'red' then 'blue' else 'red' end;

  -- Update public card with its now-revealed color
  select jsonb_agg(
    case
      when (c->>'index')::int = p_card_index then
        c || jsonb_build_object(
          'revealed', true,
          'color', v_color,
          'revealedBy', jsonb_build_object('id', v_uid, 'name', v_me.display_name, 'team', v_me.team)
        )
      else c
    end order by (c->>'index')::int
  ) into v_new_cards
  from jsonb_array_elements(v_game.public_cards) as c;

  v_rem_red := v_game.remaining_red - case when v_color = 'red' then 1 else 0 end;
  v_rem_blue := v_game.remaining_blue - case when v_color = 'blue' then 1 else 0 end;
  v_guesses_made := v_game.guesses_made + 1;
  v_guesses_left := v_game.guesses_left;
  v_turn := v_game.turn;
  v_phase := v_game.phase;
  v_clue := v_game.current_clue;

  v_history := v_game.history || jsonb_build_array(
    jsonb_build_object(
      'id', jsonb_array_length(v_game.history) + 1,
      'type', 'guess',
      'team', v_me.team,
      'playerName', v_me.display_name,
      'cardIndex', p_card_index,
      'en', v_card->>'en',
      'ar', v_card->>'ar',
      'color', v_color,
      'timestamp', (extract(epoch from now()) * 1000)::bigint
    )
  );

  if v_color = 'assassin' then
    v_phase := 'ended';
    v_winner := v_other;
    v_win_reason := 'assassin';
    v_guesses_left := 0;
    v_outcome := 'assassin';
  elsif v_rem_red <= 0 then
    v_phase := 'ended';
    v_winner := 'red';
    v_win_reason := 'agents';
    v_guesses_left := 0;
    v_outcome := v_color;
  elsif v_rem_blue <= 0 then
    v_phase := 'ended';
    v_winner := 'blue';
    v_win_reason := 'agents';
    v_guesses_left := 0;
    v_outcome := v_color;
  elsif v_color = v_me.team then
    v_guesses_left := v_guesses_left - 1;
    if v_guesses_left <= 0 then
      v_turn := v_other;
      v_phase := 'clue';
      v_clue := null;
      v_guesses_left := 0;
      v_guesses_made := 0;
      v_outcome := 'correct_turn_end';
    else
      v_outcome := 'correct';
    end if;
  else
    v_turn := v_other;
    v_phase := 'clue';
    v_clue := null;
    v_guesses_left := 0;
    v_guesses_made := 0;
    v_outcome := case when v_color = 'neutral' then 'neutral' else 'opponent' end;
  end if;

  if v_phase = 'ended' then
    v_history := v_history || jsonb_build_array(
      jsonb_build_object(
        'id', jsonb_array_length(v_history) + 1,
        'type', 'win',
        'team', v_winner,
        'reason', v_win_reason,
        'timestamp', (extract(epoch from now()) * 1000)::bigint
      )
    );
    update public.rooms set status = 'ended', last_activity_at = now() where id = v_room.id;
  else
    update public.rooms set last_activity_at = now() where id = v_room.id;
  end if;

  update public.games
  set public_cards = v_new_cards,
      remaining_red = greatest(0, v_rem_red),
      remaining_blue = greatest(0, v_rem_blue),
      turn = v_turn,
      phase = v_phase,
      current_clue = v_clue,
      guesses_left = v_guesses_left,
      guesses_made = v_guesses_made,
      winner = v_winner,
      win_reason = v_win_reason,
      history = v_history,
      ended_at = case when v_phase = 'ended' then now() else null end
  where room_id = v_room.id;

  return jsonb_build_object('ok', true, 'outcome', v_outcome);
end;
$$;

-- =============================================================================
-- 13. End Turn & Return to Lobby
-- =============================================================================
create or replace function public.end_turn(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
  v_me public.room_players%rowtype;
  v_game public.games%rowtype;
  v_other text;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;

  select * into v_me from public.room_players where room_id = v_room.id and user_id = v_uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'You are not in this room.'); end if;

  select * into v_game from public.games where room_id = v_room.id for update;
  if not found or v_game.phase <> 'guess' then return jsonb_build_object('ok', false, 'error', 'Cannot end turn right now.'); end if;
  if v_me.role <> 'operative' then return jsonb_build_object('ok', false, 'error', 'Only Operatives can end the guessing phase.'); end if;
  if v_me.team <> v_game.turn then return jsonb_build_object('ok', false, 'error', 'It is not your team''s turn.'); end if;
  if v_game.guesses_made < 1 and (v_game.current_clue->>'count')::int > 0 then
    return jsonb_build_object('ok', false, 'error', 'Make at least one guess before ending your turn.');
  end if;

  v_other := case when v_game.turn = 'red' then 'blue' else 'red' end;
  update public.games
  set turn = v_other,
      phase = 'clue',
      current_clue = null,
      guesses_left = 0,
      guesses_made = 0,
      history = v_game.history || jsonb_build_array(
        jsonb_build_object(
          'id', jsonb_array_length(v_game.history) + 1,
          'type', 'end_turn',
          'team', v_me.team,
          'playerName', v_me.display_name,
          'timestamp', (extract(epoch from now()) * 1000)::bigint
        )
      )
  where room_id = v_room.id;

  update public.rooms set last_activity_at = now() where id = v_room.id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.return_to_lobby(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;
  if v_room.host_id <> v_uid then return jsonb_build_object('ok', false, 'error', 'Only the host can return to the lobby.'); end if;

  delete from public.game_secrets where room_id = v_room.id;
  delete from public.games where room_id = v_room.id;
  update public.rooms set status = 'lobby', last_activity_at = now() where id = v_room.id;
  update public.room_players set ready = (user_id = v_room.host_id) where room_id = v_room.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- =============================================================================
-- Explicit execute grants for authenticated users (anonymous sign-in = authenticated)
-- =============================================================================
grant execute on function public.list_public_rooms() to anon, authenticated;
grant execute on function public.get_room_state(text) to authenticated;
grant execute on function public.create_room(text, text, text, boolean, text, integer, text) to authenticated;
grant execute on function public.join_room(text, text, text) to authenticated;
grant execute on function public.quick_play(text, text) to authenticated;
grant execute on function public.leave_room(text) to authenticated;
grant execute on function public.update_player_selection(text, text, text, boolean) to authenticated;
grant execute on function public.update_room_settings(text, text) to authenticated;
grant execute on function public.kick_player(text, uuid) to authenticated;
grant execute on function public.start_codenames_game(text) to authenticated;
grant execute on function public.submit_clue(text, text, text) to authenticated;
grant execute on function public.reveal_card(text, integer) to authenticated;
grant execute on function public.end_turn(text) to authenticated;
grant execute on function public.return_to_lobby(text) to authenticated;
