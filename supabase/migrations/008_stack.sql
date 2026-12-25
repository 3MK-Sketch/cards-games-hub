begin;
create or replace function public.pop_depart() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if exists(select from rooms where id=old.room_id and game_id='uno') then
 -- A departing spectator must not reset an active table.
 update pop_rounds set hands=hands-old.user_id::text,
 board=jsonb_set(jsonb_set(board,'{order}',(board->'order')-old.user_id::text),'{eliminated}',(board->'eliminated')-old.user_id::text)
 where room_id=old.room_id and (board->'eliminated') ? old.user_id::text
 and exists(select from rooms where id=old.room_id and status='playing');
 if found then
  update rooms set host_id=(select user_id from room_players where room_id=old.room_id order by joined_at limit 1)
  where id=old.room_id and (host_id=old.user_id or host_id is null);
  return old;
 end if;
 delete from pop_rounds where room_id=old.room_id;
 update rooms set status='lobby',host_id=case when host_id=old.user_id or host_id is null then
 (select user_id from room_players where room_id=old.room_id order by joined_at limit 1) else host_id end where id=old.room_id;
 delete from rooms where id=old.room_id and not exists(select from room_players where room_id=old.room_id);
 end if;
 return old;
end $$;
create or replace function public.pop_move(p_code text,p_action text,p_value text,p_rev text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 r rooms%rowtype; u text:=auth.uid()::text; seats text[]; eliminated jsonb:='[]'; ids text[]; n int; moves int:=0; i int; j int;
 b jsonb; h jsonb:='{}'; a jsonb; c text; k text; topcard text; echo text;
 flips boolean; revs jsonb:='{}'; tmp jsonb; d int:=1; step int:=1; debt int:=0; dark boolean:=false; win text; msg text; target text;
begin
 select * into r from rooms where code=p_code and game_id='uno' for update;
 select array_agg(user_id::text order by joined_at,user_id) into ids from room_players where room_id=r.id;
 n:=cardinality(ids);
 if u is null or array_position(ids,u) is null then raise exception 'Join this table first'; end if;
 seats:=ids; flips:=r.pop_mode='Flip';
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
  eliminated:=coalesce(b->'eliminated','[]'::jsonb);
  ids:=array(select player from unnest(seats) as player where not (eliminated ? player));
  n:=cardinality(ids);
  if array_position(ids,u) is null then raise exception 'Spectators cannot play'; end if;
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
    if left(k,1)<>'+' then raise exception 'Draw or add a draw card'; end if;
    if substr(k,2)::int < substr(topcard,3)::int then raise exception 'Play an equal or higher draw card'; end if;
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
   end if;
   if jsonb_array_length(a)=0 then win:=u; end if;
  else raise exception 'Invalid move'; end if;
  h:=jsonb_set(h,array[u],a); i:=1+mod(i-1+2*n+d*step,n);
  if r.pop_mode='No Mercy' and jsonb_array_length(a)>25 then
   eliminated:=eliminated||jsonb_build_array(u);
   msg:='Eliminated';
   if n=2 then win:=ids[i]; msg:='Last player standing'; end if;
  end if;
  if flips and k='F' then tmp:=h; h:=revs; revs:=tmp; end if;
 end if;
 if r.pop_mode<>'No Mercy' and win is null and (moves>=80 or exists(select from jsonb_each(h) where jsonb_array_length(value)>=25)) then
  select key into win from jsonb_each(h) order by jsonb_array_length(value),mod(array_position(ids,key)-i+n,n) limit 1;
  msg:='Fewest cards wins';
 end if;
 b:=jsonb_build_object('actor',u,'opposite',revs,'moves',moves,'rev',gen_random_uuid(),'turn',ids[i],'top',topcard,'echo',echo,'dir',d,'dark',dark,'winner',win,'message',msg,'debt',debt,'order',seats,'eliminated',eliminated);
 insert into pop_rounds values(r.id,b,h) on conflict(room_id) do update set board=excluded.board,hands=excluded.hands;
 update rooms set status=case when win is null then 'playing' else 'ended' end,last_activity_at=now() where id=r.id;
 return jsonb_build_object('ok',true);
end $$;
commit;
