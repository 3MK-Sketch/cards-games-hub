-- =============================================================================
-- Cards Games Hub — 001 Initial Schema & Strict Row Level Security (RLS)
-- Free-tier friendly PostgreSQL schema for Supabase + GitHub Pages.
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Profiles (lightweight player display names tied to auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 24),
  avatar_color text not null default '#f59e0b',
  updated_at timestamptz not null default now()
);

-- 2. Bilingual Words Dictionary (300 unique pairs seeded separately)
create table if not exists public.words (
  id integer primary key,
  en text not null unique,
  ar text not null unique
);

-- 3. Multiplayer Rooms
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{4,10}$'),
  name text not null check (char_length(name) between 1 and 36),
  game_id text not null default 'codenames',
  is_public boolean not null default true,
  password_hash text, -- bcrypt hash via pgcrypto (NULL = no password)
  max_players integer not null default 12 check (max_players between 4 and 20),
  host_id uuid references auth.users(id) on delete set null,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'ended')),
  language text not null default 'bilingual' check (language in ('en', 'ar', 'bilingual')),
  previous_word_ids integer[] not null default '{}',
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);

create index if not exists idx_rooms_public_status on public.rooms (is_public, status, created_at desc);
create index if not exists idx_rooms_last_activity on public.rooms (last_activity_at);

-- 4. Room Players (team, role, ready status)
create table if not exists public.room_players (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 24),
  avatar_color text not null default '#f59e0b',
  team text not null check (team in ('red', 'blue')),
  role text not null check (role in ('spymaster', 'operative')),
  ready boolean not null default false,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists idx_room_players_user on public.room_players (user_id);

-- 5. Public Game State (contains NO unrevealed secret card colors!)
create table if not exists public.games (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  game_id text not null default 'codenames',
  language text not null default 'bilingual' check (language in ('en', 'ar', 'bilingual')),
  starting_team text not null check (starting_team in ('red', 'blue')),
  turn text not null check (turn in ('red', 'blue')),
  phase text not null check (phase in ('clue', 'guess', 'ended')),
  current_clue jsonb, -- { word, count, displayCount, team, givenByName }
  guesses_left integer not null default 0,
  guesses_made integer not null default 0,
  remaining_red integer not null,
  remaining_blue integer not null,
  winner text check (winner in ('red', 'blue')),
  win_reason text check (win_reason in ('agents', 'assassin')),
  -- Public cards array: [{ index, wordId, en, ar, revealed, color (NULL until revealed!), revealedBy }]
  public_cards jsonb not null,
  history jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

-- 6. Secret Answer Key Table — NEVER readable directly by clients!
create table if not exists public.game_secrets (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  -- Array of 25 strings: 'red' | 'blue' | 'neutral' | 'assassin'
  secret_colors text[] not null check (array_length(secret_colors, 1) = 25),
  word_ids integer[] not null check (array_length(word_ids, 1) = 25),
  created_at timestamptz not null default now()
);

-- =============================================================================
-- Helper Function (SECURITY DEFINER) to check room membership without RLS recursion
-- =============================================================================
create or replace function public.is_room_member(p_room_id uuid, p_user_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.room_players
    where room_id = p_room_id and user_id = p_user_id
  );
$$;

-- =============================================================================
-- Enable Row Level Security (RLS) on EVERY table
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.words enable row level security;
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.games enable row level security;
alter table public.game_secrets enable row level security;

-- PROFILES: users can read/write only their own profile
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_upsert_own" on public.profiles;
create policy "profiles_upsert_own" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- WORDS: read-only dictionary
drop policy if exists "words_read_all" on public.words;
create policy "words_read_all" on public.words
  for select using (true);

-- ROOMS: public rooms visible to all; private rooms visible ONLY to members
-- NOTE: password_hash must NEVER be exposed — always use list_public_rooms() RPC or get_room_state() RPC.
-- Even direct table select is restricted here; writes are RPC-only.
drop policy if exists "rooms_select_public_or_member" on public.rooms;
create policy "rooms_select_public_or_member" on public.rooms
  for select using (
    is_public = true or public.is_room_member(id, auth.uid())
  );

-- ROOM_PLAYERS: visible ONLY to members of the same room; writes are RPC-only
drop policy if exists "room_players_select_members" on public.room_players;
create policy "room_players_select_members" on public.room_players
  for select using (
    public.is_room_member(room_id, auth.uid())
  );

-- GAMES: public game state visible ONLY to members of that room; writes are RPC-only
drop policy if exists "games_select_members" on public.games;
create policy "games_select_members" on public.games
  for select using (
    public.is_room_member(room_id, auth.uid())
  );

-- GAME_SECRETS: NO SELECT/INSERT/UPDATE/DELETE policies!
-- Completely locked down from anon and authenticated roles.
-- Only SECURITY DEFINER PostgreSQL RPC functions can access it.
revoke all on table public.game_secrets from anon, authenticated;

-- Also lock down direct table writes on rooms, room_players, games
revoke insert, update, delete on table public.rooms from anon, authenticated;
revoke insert, update, delete on table public.room_players from anon, authenticated;
revoke insert, update, delete on table public.games from anon, authenticated;
revoke select (password_hash) on table public.rooms from anon, authenticated;
