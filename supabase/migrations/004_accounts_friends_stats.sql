-- =============================================================================
-- Cards Games Hub — 004 Shared Platform Structure:
--   1. Profiles (permanent player accounts: unique username, player_code, avatar)
--   2. Friendships (requests, accepted friends, cross-game list)
--   3. Presence (online / in_lobby / in_game / offline status)
--   4. Game Statistics (wins, losses, streaks, achievements per game)
--   5. Game Invites (friend invitations to active rooms)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PROFILES — extend existing table cleanly
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists username text,
  add column if not exists player_code text,
  add column if not exists avatar_emoji text not null default '🃏',
  add column if not exists is_guest boolean not null default false,
  add column if not exists created_at timestamptz not null default now();

-- Case-insensitive unique username constraint (only when username is set)
create unique index if not exists idx_profiles_username_ci
  on public.profiles (lower(username))
  where username is not null;

-- Unique permanent Player ID (e.g. CGH-A7K2M9)
create unique index if not exists idx_profiles_player_code
  on public.profiles (player_code)
  where player_code is not null;

create or replace function public.generate_player_code()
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
    candidate := 'CGH-';
    for i in 1..6 loop
      rnd := (floor(random() * length(alphabet))::integer) + 1;
      candidate := candidate || substr(alphabet, rnd, 1);
    end loop;
    if not exists (select 1 from public.profiles where player_code = candidate) or attempts > 40 then
      return candidate;
    end if;
  end loop;
end;
$$;

-- Allow authenticated users to search/read public profile columns (never emails/passwords)
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles
  for select using (auth.uid() is not null);

-- -----------------------------------------------------------------------------
-- 2. FRIENDSHIPS — friend requests & accepted cross-game relationships
-- -----------------------------------------------------------------------------
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requester_id <> addressee_id)
);

-- Prevent duplicate or reversed relationship rows (A->B and B->A)
create unique index if not exists idx_friendships_pair
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists idx_friendships_requester on public.friendships (requester_id, status);
create index if not exists idx_friendships_addressee on public.friendships (addressee_id, status);

alter table public.friendships enable row level security;

drop policy if exists "friendships_select_own" on public.friendships;
create policy "friendships_select_own" on public.friendships
  for select using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- All friendship writes go through SECURITY DEFINER RPCs
revoke insert, update, delete on table public.friendships from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. PRESENCE — online / offline / in_lobby / in_game status
-- -----------------------------------------------------------------------------
create table if not exists public.user_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'online' check (status in ('online', 'in_lobby', 'in_game', 'offline')),
  current_room_code text,
  last_seen_at timestamptz not null default now()
);

alter table public.user_presence enable row level security;

drop policy if exists "presence_select_self_or_friends" on public.user_presence;
create policy "presence_select_self_or_friends" on public.user_presence
  for select using (
    auth.uid() = user_id
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = user_id)
          or (f.addressee_id = auth.uid() and f.requester_id = user_id))
    )
  );

revoke insert, update, delete on table public.user_presence from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. GAME STATISTICS — wins, losses, streaks & achievements per game
-- -----------------------------------------------------------------------------
create table if not exists public.game_stats (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null default 'codenames',
  games_played integer not null default 0,
  wins integer not null default 0,
  losses integer not null default 0,
  win_streak integer not null default 0,
  best_streak integer not null default 0,
  achievements jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

alter table public.game_stats enable row level security;

drop policy if exists "game_stats_select_authenticated" on public.game_stats;
create policy "game_stats_select_authenticated" on public.game_stats
  for select using (auth.uid() is not null);

revoke insert, update, delete on table public.game_stats from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. GAME INVITES — invite friends directly to an active room
-- -----------------------------------------------------------------------------
create table if not exists public.game_invites (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references auth.users(id) on delete cascade,
  to_user_id uuid not null references auth.users(id) on delete cascade,
  room_code text not null,
  game_id text not null default 'codenames',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_game_invites_recipient
  on public.game_invites (to_user_id, status, created_at desc);

alter table public.game_invites enable row level security;

drop policy if exists "invites_select_recipient_or_sender" on public.game_invites;
create policy "invites_select_recipient_or_sender" on public.game_invites
  for select using (auth.uid() = to_user_id or auth.uid() = from_user_id);

revoke insert, update, delete on table public.game_invites from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Helper: auto-record wins/losses/achievements when a match ends
-- -----------------------------------------------------------------------------
create or replace function public.record_game_result(
  p_room_id uuid,
  p_game_id text,
  p_winner_team text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  v_won boolean;
  v_games integer;
  v_wins integer;
  v_losses integer;
  v_streak integer;
  v_best integer;
  v_ach jsonb;
begin
  for rec in
    select user_id, team from public.room_players where room_id = p_room_id
  loop
    v_won := (rec.team = p_winner_team);

    insert into public.game_stats (user_id, game_id)
    values (rec.user_id, p_game_id)
    on conflict (user_id, game_id) do nothing;

    select games_played, wins, losses, win_streak, best_streak, achievements
      into v_games, v_wins, v_losses, v_streak, v_best, v_ach
    from public.game_stats
    where user_id = rec.user_id and game_id = p_game_id;

    v_games := v_games + 1;
    if v_won then
      v_wins := v_wins + 1;
      v_streak := v_streak + 1;
      v_best := greatest(v_best, v_streak);
    else
      v_losses := v_losses + 1;
      v_streak := 0;
    end if;

    -- Unlock lightweight milestone achievements
    if v_wins >= 1 and not (v_ach @> '["first_win"]'::jsonb) then
      v_ach := v_ach || '["first_win"]'::jsonb;
    end if;
    if v_games >= 10 and not (v_ach @> '["veteran_10"]'::jsonb) then
      v_ach := v_ach || '["veteran_10"]'::jsonb;
    end if;
    if v_best >= 3 and not (v_ach @> '["streak_3"]'::jsonb) then
      v_ach := v_ach || '["streak_3"]'::jsonb;
    end if;
    if v_wins >= 25 and not (v_ach @> '["champion_25"]'::jsonb) then
      v_ach := v_ach || '["champion_25"]'::jsonb;
    end if;

    update public.game_stats
    set games_played = v_games,
        wins = v_wins,
        losses = v_losses,
        win_streak = v_streak,
        best_streak = v_best,
        achievements = v_ach,
        updated_at = now()
    where user_id = rec.user_id and game_id = p_game_id;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- PROFILE RPCs
-- -----------------------------------------------------------------------------
create or replace function public.get_my_profile()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_stats jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then
    return jsonb_build_object('ok', true, 'profile', null);
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'gameId', gs.game_id,
      'gamesPlayed', gs.games_played,
      'wins', gs.wins,
      'losses', gs.losses,
      'winStreak', gs.win_streak,
      'bestStreak', gs.best_streak,
      'achievements', gs.achievements
    )
  ), '[]'::jsonb)
  into v_stats
  from public.game_stats gs
  where gs.user_id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'profile', jsonb_build_object(
      'id', v_prof.id,
      'playerCode', v_prof.player_code,
      'username', v_prof.username,
      'displayName', v_prof.display_name,
      'avatarEmoji', v_prof.avatar_emoji,
      'avatarColor', v_prof.avatar_color,
      'isGuest', v_prof.is_guest,
      'createdAt', v_prof.created_at,
      'stats', v_stats
    )
  );
end;
$$;

create or replace function public.upsert_my_profile(
  p_username text default null,
  p_display_name text default null,
  p_avatar_emoji text default null,
  p_avatar_color text default null,
  p_is_guest boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.profiles%rowtype;
  v_username text := nullif(lower(btrim(coalesce(p_username, ''))), '');
  v_display text := public.clean_text(coalesce(p_display_name, p_username), 24, 'Player');
  v_emoji text := coalesce(nullif(left(btrim(coalesce(p_avatar_emoji, '')), 4), ''), '🃏');
  v_color text := coalesce(nullif(btrim(coalesce(p_avatar_color, '')), ''), '#f59e0b');
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  if v_username is not null then
    if v_username !~ '^[a-z0-9_]{3,20}$' then
      return jsonb_build_object('ok', false, 'error', 'Username must be 3–20 characters (letters, numbers, underscore only).');
    end if;
    if exists (select 1 from public.profiles where lower(username) = v_username and id <> v_uid) then
      return jsonb_build_object('ok', false, 'error', 'That username is already taken.');
    end if;
  end if;

  if v_color !~ '^#[0-9a-fA-F]{6}$' then
    v_color := '#f59e0b';
  end if;

  select * into v_existing from public.profiles where id = v_uid;
  if not found then
    insert into public.profiles (id, username, player_code, display_name, avatar_emoji, avatar_color, is_guest)
    values (
      v_uid,
      v_username,
      public.generate_player_code(),
      v_display,
      v_emoji,
      v_color,
      coalesce(p_is_guest, false)
    );
  else
    update public.profiles
    set username = coalesce(v_username, username),
        player_code = coalesce(player_code, public.generate_player_code()),
        display_name = coalesce(nullif(public.clean_text(p_display_name, 24, ''), ''), display_name),
        avatar_emoji = coalesce(nullif(left(btrim(coalesce(p_avatar_emoji, '')), 4), ''), avatar_emoji),
        avatar_color = coalesce(case when p_avatar_color ~ '^#[0-9a-fA-F]{6}$' then p_avatar_color else null end, avatar_color),
        is_guest = case when p_is_guest = false then false else is_guest end,
        updated_at = now()
    where id = v_uid;
  end if;

  insert into public.user_presence (user_id, status, last_seen_at)
  values (v_uid, 'online', now())
  on conflict (user_id) do update set status = 'online', last_seen_at = now();

  return public.get_my_profile();
end;
$$;

-- -----------------------------------------------------------------------------
-- PRESENCE RPC
-- -----------------------------------------------------------------------------
create or replace function public.update_my_presence(
  p_status text default 'online',
  p_room_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_status text := case when p_status in ('online', 'in_lobby', 'in_game', 'offline') then p_status else 'online' end;
begin
  if v_uid is null then return jsonb_build_object('ok', false); end if;

  insert into public.user_presence (user_id, status, current_room_code, last_seen_at)
  values (v_uid, v_status, nullif(upper(btrim(coalesce(p_room_code, ''))), ''), now())
  on conflict (user_id) do update
  set status = excluded.status,
      current_room_code = excluded.current_room_code,
      last_seen_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- FRIENDS RPCs
-- -----------------------------------------------------------------------------
create or replace function public.search_players_by_username(p_query text)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_uid uuid := auth.uid();
  v_q text := lower(btrim(coalesce(p_query, '')));
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'Authentication required.'); end if;
  if char_length(v_q) < 2 then return jsonb_build_object('ok', true, 'players', '[]'::jsonb); end if;

  return jsonb_build_object(
    'ok', true,
    'players', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'username', p.username,
          'displayName', p.display_name,
          'playerCode', p.player_code,
          'avatarEmoji', p.avatar_emoji,
          'avatarColor', p.avatar_color,
          'relationship', coalesce((
            select case
              when f.status = 'accepted' then 'friend'
              when f.requester_id = v_uid then 'outgoing'
              else 'incoming'
            end
            from public.friendships f
            where (f.requester_id = v_uid and f.addressee_id = p.id)
               or (f.addressee_id = v_uid and f.requester_id = p.id)
            limit 1
          ), 'none')
        ) order by p.username asc
      )
      from public.profiles p
      where p.id <> v_uid
        and p.username is not null
        and (lower(p.username) like '%' || v_q || '%' or lower(p.player_code) = v_q)
      limit 15
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.send_friend_request(p_target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'Authentication required.'); end if;
  if p_target_user_id is null or p_target_user_id = v_uid then
    return jsonb_build_object('ok', false, 'error', 'Invalid player.');
  end if;
  if not exists (select 1 from public.profiles where id = p_target_user_id) then
    return jsonb_build_object('ok', false, 'error', 'Player not found.');
  end if;
  if exists (
    select 1 from public.friendships
    where least(requester_id, addressee_id) = least(v_uid, p_target_user_id)
      and greatest(requester_id, addressee_id) = greatest(v_uid, p_target_user_id)
  ) then
    return jsonb_build_object('ok', false, 'error', 'A friendship or request already exists.');
  end if;

  insert into public.friendships (requester_id, addressee_id, status)
  values (v_uid, p_target_user_id, 'pending');

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.respond_friend_request(p_friendship_id uuid, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.friendships%rowtype;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'Authentication required.'); end if;
  select * into v_row from public.friendships where id = p_friendship_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'Friend request not found.'); end if;

  if p_action = 'accept' then
    if v_row.addressee_id <> v_uid then
      return jsonb_build_object('ok', false, 'error', 'Only the recipient can accept this request.');
    end if;
    update public.friendships set status = 'accepted', updated_at = now() where id = p_friendship_id;
    return jsonb_build_object('ok', true);
  elsif p_action = 'decline' then
    if v_row.addressee_id <> v_uid and v_row.requester_id <> v_uid then
      return jsonb_build_object('ok', false, 'error', 'Not authorized.');
    end if;
    delete from public.friendships where id = p_friendship_id;
    return jsonb_build_object('ok', true);
  end if;

  return jsonb_build_object('ok', false, 'error', 'Invalid action.');
end;
$$;

create or replace function public.remove_friend(p_friendship_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'Authentication required.'); end if;
  delete from public.friendships
  where id = p_friendship_id
    and (requester_id = v_uid or addressee_id = v_uid);
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.get_friends_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_uid uuid := auth.uid();
  v_friends jsonb;
  v_incoming jsonb;
  v_outgoing jsonb;
  v_invites jsonb;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'Authentication required.'); end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'friendshipId', f.id,
      'id', p.id,
      'username', p.username,
      'displayName', p.display_name,
      'playerCode', p.player_code,
      'avatarEmoji', p.avatar_emoji,
      'avatarColor', p.avatar_color,
      'status', case
        when up.last_seen_at is not null and up.last_seen_at > now() - interval '3 minutes' then up.status
        else 'offline'
      end,
      'currentRoomCode', up.current_room_code
    ) order by (case when up.last_seen_at > now() - interval '3 minutes' and up.status <> 'offline' then 0 else 1 end), p.display_name
  ), '[]'::jsonb)
  into v_friends
  from public.friendships f
  join public.profiles p on p.id = case when f.requester_id = v_uid then f.addressee_id else f.requester_id end
  left join public.user_presence up on up.user_id = p.id
  where f.status = 'accepted'
    and (f.requester_id = v_uid or f.addressee_id = v_uid);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'friendshipId', f.id,
      'id', p.id,
      'username', p.username,
      'displayName', p.display_name,
      'playerCode', p.player_code,
      'avatarEmoji', p.avatar_emoji,
      'avatarColor', p.avatar_color,
      'createdAt', f.created_at
    ) order by f.created_at desc
  ), '[]'::jsonb)
  into v_incoming
  from public.friendships f
  join public.profiles p on p.id = f.requester_id
  where f.status = 'pending' and f.addressee_id = v_uid;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'friendshipId', f.id,
      'id', p.id,
      'username', p.username,
      'displayName', p.display_name,
      'playerCode', p.player_code,
      'avatarEmoji', p.avatar_emoji,
      'avatarColor', p.avatar_color,
      'createdAt', f.created_at
    ) order by f.created_at desc
  ), '[]'::jsonb)
  into v_outgoing
  from public.friendships f
  join public.profiles p on p.id = f.addressee_id
  where f.status = 'pending' and f.requester_id = v_uid;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'inviteId', gi.id,
      'fromUserId', p.id,
      'fromName', p.display_name,
      'fromUsername', p.username,
      'roomCode', gi.room_code,
      'gameId', gi.game_id,
      'createdAt', gi.created_at
    ) order by gi.created_at desc
  ), '[]'::jsonb)
  into v_invites
  from public.game_invites gi
  join public.profiles p on p.id = gi.from_user_id
  where gi.to_user_id = v_uid
    and gi.status = 'pending'
    and gi.created_at > now() - interval '30 minutes';

  return jsonb_build_object(
    'ok', true,
    'friends', v_friends,
    'incoming', v_incoming,
    'outgoing', v_outgoing,
    'invites', v_invites
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- GAME INVITE RPCs
-- -----------------------------------------------------------------------------
create or replace function public.send_game_invite(
  p_to_user_id uuid,
  p_room_code text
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
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'Authentication required.'); end if;

  select * into v_room from public.rooms where code = v_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'Room not found.'); end if;
  if not public.is_room_member(v_room.id, v_uid) then
    return jsonb_build_object('ok', false, 'error', 'You must be inside the room to send invites.');
  end if;
  if not exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and least(f.requester_id, f.addressee_id) = least(v_uid, p_to_user_id)
      and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, p_to_user_id)
  ) then
    return jsonb_build_object('ok', false, 'error', 'You can only invite accepted friends.');
  end if;

  insert into public.game_invites (from_user_id, to_user_id, room_code, game_id, status)
  values (v_uid, p_to_user_id, v_code, v_room.game_id, 'pending');

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.dismiss_game_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.game_invites
  set status = 'dismissed'
  where id = p_invite_id and to_user_id = auth.uid();
  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- LEADERBOARD RPC
-- -----------------------------------------------------------------------------
create or replace function public.get_leaderboard(p_game_id text default 'codenames')
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'rank', rn,
      'id', id,
      'username', username,
      'displayName', display_name,
      'playerCode', player_code,
      'avatarEmoji', avatar_emoji,
      'avatarColor', avatar_color,
      'wins', wins,
      'losses', losses,
      'gamesPlayed', games_played,
      'bestStreak', best_streak
    ) order by rn
  ), '[]'::jsonb)
  from (
    select
      row_number() over (order by gs.wins desc, gs.best_streak desc, gs.games_played asc) as rn,
      p.id, p.username, p.display_name, p.player_code, p.avatar_emoji, p.avatar_color,
      gs.wins, gs.losses, gs.games_played, gs.best_streak
    from public.game_stats gs
    join public.profiles p on p.id = gs.user_id
    where gs.game_id = coalesce(p_game_id, 'codenames')
      and gs.games_played > 0
    limit 25
  ) t;
$$;

-- -----------------------------------------------------------------------------
-- Hook automatic stat recording into reveal_card when a match finishes
-- -----------------------------------------------------------------------------
create or replace function public.trg_record_codenames_finish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.phase = 'ended' and (old.phase is distinct from 'ended') and new.winner is not null then
    perform public.record_game_result(new.room_id, new.game_id, new.winner);
  end if;
  return new;
end;
$$;

drop trigger if exists after_codenames_win on public.games;
create trigger after_codenames_win
  after update of phase on public.games
  for each row
  execute function public.trg_record_codenames_finish();

-- Grants
grant execute on function public.get_my_profile() to authenticated;
grant execute on function public.upsert_my_profile(text, text, text, text, boolean) to authenticated;
grant execute on function public.update_my_presence(text, text) to authenticated;
grant execute on function public.search_players_by_username(text) to authenticated;
grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.respond_friend_request(uuid, text) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.get_friends_overview() to authenticated;
grant execute on function public.send_game_invite(uuid, text) to authenticated;
grant execute on function public.dismiss_game_invite(uuid) to authenticated;
grant execute on function public.get_leaderboard(text) to anon, authenticated;
