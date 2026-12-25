begin;
alter table public.rooms drop constraint if exists rooms_max_players_check;
alter table public.rooms add constraint rooms_max_players_check check(max_players between 2 and 20);
alter table public.rooms add column if not exists pop_mode text default 'Classic';
create table if not exists public.pop_rounds(room_id uuid primary key references public.rooms on delete cascade, board jsonb, hands jsonb);
alter table public.pop_rounds enable row level security;
revoke all on public.pop_rounds from public,anon,authenticated;
create or replace function public.pop_depart() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if exists(select from rooms where id=old.room_id and game_id='uno') then
 delete from pop_rounds where room_id=old.room_id;
 update rooms set status='lobby',host_id=case when host_id=old.user_id or host_id is null then
 (select user_id from room_players where room_id=old.room_id order by joined_at limit 1) else host_id end where id=old.room_id;
 delete from rooms where id=old.room_id and not exists(select from room_players where room_id=old.room_id);
 end if;
 return old;
end $$;
drop trigger if exists pop_departure on public.room_players;
create trigger pop_departure after delete on public.room_players for each row execute function public.pop_depart();
create or replace function public.get_room_state(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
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
      'settings', jsonb_build_object('language', v_room.language,'mode',v_room.pop_mode),
      'youId', v_uid,
      'players', v_players,
      'game', case when v_room.game_id='uno' then
 (select board || jsonb_build_object('hand',hands->v_uid::text,'counts',(select jsonb_object_agg(key,jsonb_array_length(value)) from jsonb_each(hands))) from pop_rounds where room_id=v_room.id)
 else v_game_json end
    )
  );
end;
$$;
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
set search_path = public, extensions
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

  if p_game_id='uno' then v_max:=greatest(2,least(10,p_max_players)); elsif p_game_id is distinct from 'codenames' then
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
  values (v_code, v_room_name, p_game_id, coalesce(p_is_public, true), v_pw_hash, v_max, v_uid, 'lobby', v_lang)
  returning id into v_room_id;

  insert into public.room_players (room_id, user_id, display_name, avatar_color, team, role, ready)
  values (v_room_id, v_uid, v_name, public.pick_avatar_color(0), 'red', 'spymaster', true);

  return public.get_room_state(v_code);
end;
$$;
create or replace function public.join_room(
  p_code text,
  p_player_name text,
  p_password text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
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

  select * into v_room from public.rooms where code = v_code for update;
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

  if (v_room.game_id='uno' and v_room.status='ended') or v_room.status = 'playing' then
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
create or replace function public.start_codenames_game(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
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
  if v_room.game_id <> 'codenames' or v_room.host_id is distinct from v_uid then return jsonb_build_object('ok', false, 'error', 'Only the host can start the game.'); end if;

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
create or replace function public.return_to_lobby(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.rooms%rowtype;
begin
  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;
  if v_uid is null or v_room.host_id is distinct from v_uid then return jsonb_build_object('ok', false, 'error', 'Only the host can return to the lobby.'); end if;

  delete from pop_rounds where room_id=v_room.id;
  delete from public.game_secrets where room_id = v_room.id;
  delete from public.games where room_id = v_room.id;
  update public.rooms set status = 'lobby', last_activity_at = now() where id = v_room.id;
  update public.room_players set ready = (user_id = v_room.host_id) where room_id = v_room.id;
  return jsonb_build_object('ok', true);
end;
$$;
-- Independent draws from a weighted pool. The echo is the previous discard.
create or replace function public.pop_pick(m text) returns text language plpgsql as $$
declare pool text[]:=array['0','1','2','3','4','5','6','7','8','9','R','S','+2','W'];
begin
 if m='Flip' then pool:=pool||array['F','F','+5','A'];
 elsif m='No Mercy' then pool:=pool||array['+4','+6','+10','D']; end if;
 return floor(random()*4)::int::text||pool[1+floor(random()*cardinality(pool))::int];
end $$;

create or replace function public.pop_move(p_code text,p_action text,p_value text,p_rev text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 r rooms%rowtype; u text:=auth.uid()::text; ids text[]; n int; moves int:=0; i int; j int;
 b jsonb; h jsonb:='{}'; a jsonb; c text; k text; topcard text; echo text;
 d int:=1; step int:=1; debt int:=0; dark boolean:=false; win text; msg text; target text;
begin
 select * into r from rooms where code=p_code and game_id='uno' for update;
 select array_agg(user_id::text order by joined_at,user_id) into ids from room_players where room_id=r.id;
 n:=cardinality(ids);
 if u is null or array_position(ids,u) is null then raise exception 'Join this table first'; end if;
 if p_action in ('mode','start') then
  if u<>r.host_id::text or r.host_id is null or r.status<>'lobby' then raise exception 'Host only in lobby'; end if;
  if p_action='mode' then
   if p_value is null or p_value not in ('Classic','Flip','No Mercy') then raise exception 'Unknown mode'; end if;
   update rooms set pop_mode=p_value where id=r.id;
   update room_players set ready=(user_id=r.host_id) where room_id=r.id;
   return jsonb_build_object('ok',true);
  end if;
  if n<2 or exists(select from room_players where room_id=r.id and not ready) then raise exception 'Need at least two players and everyone ready'; end if;
  foreach target in array ids loop
   select jsonb_agg(pop_pick(r.pop_mode)) into a from generate_series(1,7);
   h:=h||jsonb_build_object(target,a);
  end loop;
  topcard:=floor(random()*4)::int::text||floor(random()*10)::int::text;
  echo:=''; i:=1; msg:='Match color or symbol';
 else
  select board,hands into b,h from pop_rounds where room_id=r.id;
  if r.status<>'playing' or b->>'rev' is distinct from p_rev or b->>'turn' is distinct from u then raise exception 'Refresh the table or wait your turn'; end if;
  moves:=(b->>'moves')::int+1; i:=array_position(ids,u); a:=h->u; d:=(b->>'dir')::int; dark:=(b->>'dark')::boolean;
  topcard:=b->>'top'; echo:=b->>'echo'; debt:=(b->>'debt')::int;
  if p_action='draw' then
   for j in 1..greatest(1,debt) loop a:=a||jsonb_build_array(pop_pick(r.pop_mode)); end loop;
   msg:='Drew '||greatest(1,debt); debt:=0;
  elsif p_action='play' then
   j:=split_part(p_value,':',1)::int; c:=a->>j; k:=substr(c,2);
   if c is null or j<0 then raise exception 'Choose a card'; end if;
   if debt>0 then
    if left(k,1)<>'+' or debt>=20 then raise exception 'Draw the stack or add a draw card'; end if;
   elsif k not in ('W','+6','+10') and left(c,1)<>left(topcard,1) and k<>substr(topcard,2) and k<>substr(echo,2)
    and not (dark and k~'^[0-9]$' and translate(k,'0123456789','9876543210')=substr(topcard,2)) then raise exception 'Match color, symbol or echo'; end if;
   if k in ('W','+6','+10') then
    if split_part(p_value,':',2)!~'^[0-3]$' then raise exception 'Choose a color'; end if;
    c:=split_part(p_value,':',2)||k;
   end if;
   a:=a-j; echo:=topcard; topcard:=c; msg:='Played '||k;
   if k='R' then d:=-d;
   elsif k='S' then step:=2;
   elsif k='A' then step:=0;
   elsif k='F' then dark:=not dark;
   elsif k='D' then select coalesce(jsonb_agg(t),'[]') into a from jsonb_array_elements_text(a) t where left(t,1)<>left(c,1);
   elsif left(k,1)='+' then
    debt:=debt+substr(k,2)::int;
    if r.pop_mode<>'No Mercy' then
     target:=ids[1+mod(i-1+n+d,n)];
     for j in 1..debt loop h:=jsonb_set(h,array[target],(h->target)||jsonb_build_array(pop_pick(r.pop_mode))); end loop;
     debt:=0; step:=2;
    end if;
   end if;
   if jsonb_array_length(a)=0 then win:=u; end if;
  else raise exception 'Invalid move'; end if;
  h:=jsonb_set(h,array[u],a); i:=1+mod(i-1+2*n+d*step,n);
 end if;
 if win is null and (moves>=80 or exists(select from jsonb_each(h) where jsonb_array_length(value)>=25)) then
  select key into win from jsonb_each(h) order by jsonb_array_length(value),mod(array_position(ids,key)-i+n,n) limit 1;
  msg:='Fewest cards wins';
 end if;
 b:=jsonb_build_object('moves',moves,'rev',gen_random_uuid(),'turn',ids[i],'top',topcard,'echo',echo,'dir',d,'dark',dark,'winner',win,'message',msg,'debt',debt,'order',ids);
 insert into pop_rounds values(r.id,b,h) on conflict(room_id) do update set board=excluded.board,hands=excluded.hands;
 update rooms set status=case when win is null then 'playing' else 'ended' end,last_activity_at=now() where id=r.id;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.pop_move(text,text,text,text) from public,anon;
grant execute on function public.pop_move(text,text,text,text) to authenticated;
commit;
