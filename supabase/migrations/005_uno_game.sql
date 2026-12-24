-- =====================================================================
-- Cards Games Hub — Migration 005: UNO (Classic · Flip · No Mercy)
-- Supports 2–10 players, stacking penalties, Flip Light/Dark, 25-card Mercy KO
-- Run once in Supabase SQL Editor after 001–004 migrations.
-- =====================================================================

-- 1. Helper: allow UNO room settings (mode + card_theme)
alter table public.rooms
  add column if not exists game_settings jsonb not null default '{}'::jsonb;

-- 2. RPC: Start an UNO game (Host only, 2–10 connected players)
create or replace function public.uno_start_game(
  p_room_id uuid,
  p_mode text default 'classic',
  p_card_theme text default 'dark'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room record;
  v_players uuid[];
  v_game_id uuid;
  v_deck jsonb := '[]'::jsonb;
  v_colors text[] := array['red','yellow','green','blue'];
  v_c text;
  v_v text;
  v_hands jsonb := '{}'::jsonb;
  v_hand jsonb;
  v_pid uuid;
  v_top jsonb;
  v_i int;
  v_start_color text;
begin
  if p_mode not in ('classic','flip','mercy') then
    raise exception 'Invalid UNO mode: %', p_mode;
  end if;

  select * into v_room from public.rooms where id = p_room_id;
  if not found then
    raise exception 'Room not found';
  end if;
  if v_room.host_id <> v_uid then
    raise exception 'Only the host can start UNO';
  end if;

  select array_agg(player_id order by seat_order, joined_at)
    into v_players
    from public.room_players
   where room_id = p_room_id;

  if coalesce(array_length(v_players, 1), 0) < 2 or array_length(v_players, 1) > 10 then
    raise exception 'UNO requires between 2 and 10 players';
  end if;

  -- Build deck (simplified server-side seed; expand freely per mode)
  foreach v_c in array v_colors loop
    foreach v_v in array array['0','1','2','3','4','5','6','7','8','9','skip','reverse','+2'] loop
      v_deck := v_deck || jsonb_build_object('color', v_c, 'value', v_v, 'darkSide', false);
      if v_v <> '0' then
        v_deck := v_deck || jsonb_build_object('color', v_c, 'value', v_v, 'darkSide', false);
      end if;
    end loop;
    if p_mode = 'flip' then
      v_deck := v_deck || jsonb_build_object('color', v_c, 'value', 'flip', 'darkSide', false);
    elsif p_mode = 'mercy' then
      v_deck := v_deck || jsonb_build_object('color', v_c, 'value', 'discard_all', 'darkSide', false);
      v_deck := v_deck || jsonb_build_object('color', v_c, 'value', 'skip_all', 'darkSide', false);
    end if;
  end loop;

  for v_i in 1..4 loop
    v_deck := v_deck || jsonb_build_object('color', 'wild', 'value', 'wild', 'darkSide', false);
    v_deck := v_deck || jsonb_build_object('color', 'wild', 'value', case when p_mode = 'mercy' then '+6' else '+4' end, 'mercyAccent', p_mode = 'mercy');
  end loop;

  if p_mode = 'mercy' then
    for v_i in 1..4 loop
      v_deck := v_deck || jsonb_build_object('color', 'wild', 'value', '+10', 'mercyAccent', true);
      v_deck := v_deck || jsonb_build_object('color', 'wild', 'value', 'rev+4', 'mercyAccent', true);
    end loop;
  end if;

  -- Shuffle via PostgreSQL random()
  select coalesce(jsonb_agg(elem order by random()), '[]'::jsonb)
    into v_deck
    from jsonb_array_elements(v_deck) as elem;

  -- Deal 7 cards each
  foreach v_pid in array v_players loop
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
      into v_hand
      from (select elem from jsonb_array_elements(v_deck) with ordinality t(elem, ord) where ord <= 7) s;
    v_hands := jsonb_set(v_hands, array[v_pid::text], v_hand, true);
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
      into v_deck
      from (select elem from jsonb_array_elements(v_deck) with ordinality t(elem, ord) where ord > 7) s;
  end loop;

  -- Pop starting top card
  v_top := v_deck->0;
  select coalesce(jsonb_agg(elem), '[]'::jsonb)
    into v_deck
    from (select elem from jsonb_array_elements(v_deck) with ordinality t(elem, ord) where ord > 1) s;

  v_start_color := case when (v_top->>'color') = 'wild' then 'red' else (v_top->>'color') end;

  insert into public.games (room_id, game_type, status, public_state, created_at)
  values (
    p_room_id,
    'uno',
    'active',
    jsonb_build_object(
      'mode', p_mode,
      'card_theme', p_card_theme,
      'flip_side', 'light',
      'active_color', v_start_color,
      'direction', 1,
      'turn_index', 0,
      'turn_order', to_jsonb(v_players),
      'pending_draw', 0,
      'mercy_limit', case when p_mode = 'mercy' then 25 else null end,
      'draw_count', jsonb_array_length(v_deck),
      'stack', jsonb_build_array(v_top || jsonb_build_object('x', 0, 'y', 0, 'rot', 0))
    ),
    now()
  )
  returning id into v_game_id;

  insert into public.game_secrets (game_id, secret_state)
  values (v_game_id, jsonb_build_object('deck', v_deck, 'hands', v_hands));

  update public.rooms
     set status = 'playing',
         game_settings = jsonb_build_object('mode', p_mode, 'card_theme', p_card_theme)
   where id = p_room_id;

  return jsonb_build_object('game_id', v_game_id, 'mode', p_mode);
end;
$$;

grant execute on function public.uno_start_game(uuid, text, text) to authenticated;
