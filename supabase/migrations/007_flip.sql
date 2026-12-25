begin;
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
 (select (board-'opposite') || jsonb_build_object('opposite',coalesce(board->'opposite','{}'::jsonb)-v_uid::text,'hand',hands->v_uid::text,'counts',(select jsonb_object_agg(key,jsonb_array_length(value)) from jsonb_each(hands))) from pop_rounds where room_id=v_room.id)
 else v_game_json end
    )
  );
end;
$$;
create or replace function public.pop_move(p_code text,p_action text,p_value text,p_rev text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 r rooms%rowtype; u text:=auth.uid()::text; ids text[]; n int; moves int:=0; i int; j int;
 b jsonb; h jsonb:='{}'; a jsonb; c text; k text; topcard text; echo text;
 flips boolean; revs jsonb:='{}'; tmp jsonb; d int:=1; step int:=1; debt int:=0; dark boolean:=false; win text; msg text; target text;
begin
 select * into r from rooms where code=p_code and game_id='uno' for update;
 select array_agg(user_id::text order by joined_at,user_id) into ids from room_players where room_id=r.id;
 n:=cardinality(ids);
 if u is null or array_position(ids,u) is null then raise exception 'Join this table first'; end if;
 flips:=r.pop_mode='Flip';
 if p_action='end' then
  if r.host_id is distinct from auth.uid() or r.status<>'playing' then raise exception 'Only the host can end a running game'; end if;
  update pop_rounds set board=board||jsonb_build_object('ended',true,'rev',gen_random_uuid()) where room_id=r.id and board->>'rev'=p_rev;
  if not found then raise exception 'Table changed. Please try again.'; end if;
  update rooms set status='ended',last_activity_at=now() where id=r.id;
  return jsonb_build_object('ok',true);
 end if;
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
   if flips then revs:=revs||jsonb_build_object(target,(select jsonb_agg(pop_pick('Flip')) from generate_series(1,7))); end if;
   h:=h||jsonb_build_object(target,a);
  end loop;
  topcard:=floor(random()*4)::int::text||floor(random()*10)::int::text;
  echo:=''; i:=1; msg:='Match color or symbol';
 else
  select board,hands into b,h from pop_rounds where room_id=r.id;
  if r.status<>'playing' or b->>'rev' is distinct from p_rev or b->>'turn' is distinct from u then raise exception 'Refresh the table or wait your turn'; end if;
  revs:=coalesce(b->'opposite','{}');
  if flips and revs='{}'::jsonb then raise exception 'Return to lobby and restart this old Flip round'; end if;
  moves:=(b->>'moves')::int+1; i:=array_position(ids,u); a:=h->u; d:=(b->>'dir')::int; dark:=(b->>'dark')::boolean;
  topcard:=b->>'top'; echo:=b->>'echo'; debt:=(b->>'debt')::int;
  if p_action='draw' then
   for j in 1..greatest(1,debt) loop a:=a||jsonb_build_array(pop_pick(r.pop_mode)); if flips then revs:=jsonb_set(revs,array[u],(revs->u)||jsonb_build_array(pop_pick('Flip'))); end if; end loop;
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
   if flips then revs:=jsonb_set(revs,array[u],(revs->u)-j); end if;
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
     for j in 1..debt loop if flips then revs:=jsonb_set(revs,array[target],(revs->target)||jsonb_build_array(pop_pick('Flip'))); end if; h:=jsonb_set(h,array[target],(h->target)||jsonb_build_array(pop_pick(r.pop_mode))); end loop;
     debt:=0; step:=2;
    end if;
   end if;
   if jsonb_array_length(a)=0 then win:=u; end if;
  else raise exception 'Invalid move'; end if;
  h:=jsonb_set(h,array[u],a); i:=1+mod(i-1+2*n+d*step,n);
  if flips and k='F' then tmp:=h; h:=revs; revs:=tmp; end if;
 end if;
 if win is null and (moves>=80 or exists(select from jsonb_each(h) where jsonb_array_length(value)>=25)) then
  select key into win from jsonb_each(h) order by jsonb_array_length(value),mod(array_position(ids,key)-i+n,n) limit 1;
  msg:='Fewest cards wins';
 end if;
 b:=jsonb_build_object('actor',u,'opposite',revs,'moves',moves,'rev',gen_random_uuid(),'turn',ids[i],'top',topcard,'echo',echo,'dir',d,'dark',dark,'winner',win,'message',msg,'debt',debt,'order',ids);
 insert into pop_rounds values(r.id,b,h) on conflict(room_id) do update set board=excluded.board,hands=excluded.hands;
 update rooms set status=case when win is null then 'playing' else 'ended' end,last_activity_at=now() where id=r.id;
 return jsonb_build_object('ok',true);
end $$;
commit;
