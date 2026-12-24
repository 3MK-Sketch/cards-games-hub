-- =====================================================================
-- Cards Games Hub — Migration 005: UNO (Classic · Flip · No Mercy)
-- Verified against 001_initial_schema.sql (uses user_id, joined_at,
-- rooms.max_players, and keeps Codenames' games/game_secrets untouched).
-- Run once in Supabase SQL Editor after 001–004 migrations.
-- =====================================================================

-- 1. Allow 2–10 player UNO rooms + store optional mode/theme settings
alter table public.rooms
  add column if not exists game_settings jsonb not null default '{}'::jsonb;

alter table public.rooms
  drop constraint if exists rooms_max_players_check;

alter table public.rooms
  add constraint rooms_max_players_check check (max_players between 2 and 20);

-- 2. Dedicated UNO tables (never conflict with Codenames games/game_secrets!)
create table if not exists public.uno_games (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  mode text not null default 'classic' check (mode in ('classic', 'flip', 'mercy')),
  card_theme text not null default 'dark' check (card_theme in ('dark', 'light')),
  flip_side text not null default 'light' check (flip_side in ('light', 'dark')),
  active_color text not null default 'red',
  direction integer not null default 1 check (direction in (1, -1)),
  turn_index integer not null default 0,
  turn_order uuid[] not null default '{}',
  pending_draw integer not null default 0,
  mercy_limit integer,
  draw_count integer not null default 0,
  stack jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active', 'ended')),
  winner_id uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.uno_game_secrets (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  deck jsonb not null default '[]'::jsonb,
  hands jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Enable RLS: players in room can read public uno_games; NOBODY can read secrets directly
alter table public.uno_games enable row level security;
alter table public.uno_game_secrets enable row level security;

revoke all on table public.uno_game_secrets from anon, authenticated;

drop policy if exists "uno_games_select_members" on public.uno_games;
create policy "uno_games_select_members"
  on public.uno_games for select
  to authenticated
  using (public.is_room_member(room_id, auth.uid()));

-- 3. RPC: Start an UNO game (Host only, 2–10 players)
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

  if p_card_theme not in ('dark','light') then
    raise exception 'Invalid card theme: %', p_card_theme;
  end if;

  select * into v_room from public.rooms where id = p_room_id;
  if not found then
    raise exception 'Room not found';
  end if;
  if v_room.host_id <> v_uid then
    raise exception 'Only the host can start UNO';
  end if;

  -- Uses REAL columns from 001_initial_schema.sql: user_id & joined_at
  select array_agg(user_id order by joined_at)
    into v_players
    from public.room_players
   where room_id = p_room_id;

  if coalesce(array_length(v_players, 1), 0) < 2 or array_length(v_players, 1) > 10 then
    raise exception 'UNO requires between 2 and 10 players';
  end if;

  -- Build mode deck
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

  -- Shuffle
  select coalesce(jsonb_agg(elem order by random()), '[]'::jsonb)
    into v_deck
    from jsonb_array_elements(v_deck) as elem;

  -- Deal 7 cards per player keyed by user_id
  foreach v_pid in array v_players loop
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
      into v_hand
      from (select elem from jsonb_array_elements(v_deck) with ordinality t(elem, ord) where ord <= 7) s;
    v_hands := jsonb_set(v_hands, array[v_pid::text], v_hand, true);
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
      into v_deck
      from (select elem from jsonb_array_elements(v_deck) with ordinality t(elem, ord) where ord > 7) s;
  end loop;

  -- Starting discard card
  v_top := v_deck->0;
  select coalesce(jsonb_agg(elem), '[]'::jsonb)
    into v_deck
    from (select elem from jsonb_array_elements(v_deck) with ordinality t(elem, ord) where ord > 1) s;

  v_start_color := case when (v_top->>'color') = 'wild' then 'red' else (v_top->>'color') end;

  insert into public.uno_games (
    room_id, mode, card_theme, flip_side, active_color, direction,
    turn_index, turn_order, pending_draw, mercy_limit, draw_count, stack, status, updated_at
  ) values (
    p_room_id, p_mode, p_card_theme, 'light', v_start_color, 1,
    0, v_players, 0, case when p_mode = 'mercy' then 25 else null end,
    jsonb_array_length(v_deck),
    jsonb_build_array(v_top || jsonb_build_object('x', 0, 'y', 0, 'rot', 0)),
    'active', now()
  )
  on conflict (room_id) do update set
    mode = excluded.mode,
    card_theme = excluded.card_theme,
    flip_side = 'light',
    active_color = excluded.active_color,
    direction = 1,
    turn_index = 0,
    turn_order = excluded.turn_order,
    pending_draw = 0,
    mercy_limit = excluded.mercy_limit,
    draw_count = excluded.draw_count,
    stack = excluded.stack,
    status = 'active',
    winner_id = null,
    updated_at = now();

  insert into public.uno_game_secrets (room_id, deck, hands, created_at)
  values (p_room_id, v_deck, v_hands, now())
  on conflict (room_id) do update set
    deck = excluded.deck,
    hands = excluded.hands,
    created_at = now();

  update public.rooms
     set status = 'playing',
         game_settings = jsonb_build_object('mode', p_mode, 'card_theme', p_card_theme)
   where id = p_room_id;

  return jsonb_build_object('room_id', p_room_id, 'mode', p_mode, 'players', array_length(v_players, 1));
end;
$$;

grant execute on function public.uno_start_game(uuid, text, text) to authenticated;
