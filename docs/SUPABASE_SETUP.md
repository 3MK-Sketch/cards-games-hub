# Supabase Free Tier + GitHub Pages Setup Guide

This guide sets up **Cards Games Hub** 100% online on free tiers — **no Oracle Cloud, no VPS, no Node.js server, and no billing upgrades required**.

---

## 1. Create a Free Supabase Project

1. Go to [supabase.com](https://supabase.com/) and create an account.
2. Click **New Project** and choose the **Free** plan.
3. Choose a region closest to your players (e.g. Middle East / Europe).
4. Save your database password somewhere private (never put it in GitHub).

---

## 2. Enable Anonymous Sign-In (Required for RLS)

1. In your Supabase Dashboard, open **Authentication → Sign In / Providers** (or **Authentication → Providers**).
2. Find **Anonymous Sign-Ins** and toggle it **ON**.
3. Click **Save**.

> Every visitor silently receives a real `auth.uid()` session stored in their browser so Row Level Security (RLS) and PostgreSQL RPC permissions work securely without forcing account registration.

---

## 3. Run the Database Migrations & 800-Word Dictionary

Open **SQL Editor → New query** in Supabase and run these three files **in exact order**:

1. **`supabase/migrations/001_initial_schema.sql`**
   - Creates `profiles`, `words`, `rooms`, `room_players`, `games`, and `game_secrets`.
   - Enables **RLS on every table**.
   - Revokes **all** direct access to `public.game_secrets` and `rooms.password_hash` from `anon` and `authenticated`.
2. **`supabase/seed/002_words_seed.sql`**
   - Inserts the original **300 unique bilingual English–Arabic word pairs** into `public.words` (safe to re-run).
3. **`supabase/migrations/003_rpc_functions.sql`
   4. `supabase/migrations/004_accounts_friends_stats.sql` *(adds permanent accounts/profiles, friendships, presence, game stats/achievements, and friend invites)*
5. `supabase/migrations/005_add_500_words.sql`
   - Adds 500 additional familiar bilingual words (IDs 301–800).
   - Installs all `SECURITY DEFINER` RPC functions (`create_room`, `join_room`, `quick_play`, `leave_room`, `update_player_selection`, `update_room_settings`, `kick_player`, `start_codenames_game`, `get_room_state`, `submit_clue`, `reveal_card`, `end_turn`, `return_to_lobby`, `cleanup_abandoned_rooms`).

### Verify Row Level Security (Security Self-Test)

Run in SQL Editor to confirm all 800 words loaded:
```sql
select count(*) from public.words; -- Expected: 800
```

Confirm ordinary clients cannot read `game_secrets`:
- In the browser console on your deployed site, calling `supabase.from('game_secrets').select('*')` returns an **empty / permission denied** error.
- Only `get_room_state()` returns unrevealed colors — and **only** when `role = 'spymaster'` or `phase = 'ended'`.

---

## 4. Configure `frontend/config.js`

1. In Supabase Dashboard, go to **Project Settings → API** (or **API Keys**).
2. Copy:
   - **Project URL** (looks like `https://abcdefghijklm.supabase.co`)
   - **Publishable key** / **`anon` public key** (starts with `eyJ...` or `sb_publishable_...`)
3. Open `frontend/config.js` and replace the placeholders:
   ```js
   window.HUB_CONFIG = {
     APP_NAME: 'Cards Games Hub',
     VERSION: '2.0.0',
     SUPABASE_URL: 'https://YOUR_ACTUAL_PROJECT_REF.supabase.co',
     SUPABASE_ANON_KEY: 'YOUR_ACTUAL_PUBLISHABLE_OR_ANON_KEY',
     PUBLIC_ROOMS_REFRESH_MS: 18000,
   };
   ```

> **CRITICAL SECURITY RULE**: NEVER paste your `service_role` / secret key into `config.js` or any file uploaded to GitHub. Only the public `anon` / publishable key belongs in frontend code.

---

## 5. Upload to GitHub & Enable GitHub Pages

1. Create a GitHub repository (e.g. `cards-games-hub`).
2. Push this project:
   ```bash
   git init
   git add .
   git commit -m "Cards Games Hub - GitHub Pages + Supabase Free Tier"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/cards-games-hub.git
   git push -u origin main
   ```
3. Go to **Settings → Pages**:
   - Source: **Deploy from a branch**
   - Branch: `main`
   - Folder: `/frontend` (if GitHub Pages UI only offers `/` or `/docs`, copy the contents of `frontend/` into your repo root or use a simple GitHub Actions workflow deploying `./frontend`).
4. Open `https://YOUR_USERNAME.github.io/cards-games-hub/`. The status pill in the top bar will turn **Online** (green).

---

## 6. Free-Tier Optimization (20–100 Concurrent Players)

This architecture is tuned to stay comfortably within Supabase Free Tier quotas:

- **Minimal Broadcast payloads**: Rooms send tiny `{ ts }` refresh pings instead of full 25-card boards, preventing wasted Realtime bandwidth.
- **Scoped channels**: Players subscribe only to `public_rooms` (lightweight presence + room refresh) and their single active `room:<CODE>` channel.
- **No Postgres Changes CDC firehose**: Using Broadcast + RPC avoids expensive row-by-row database replication broadcasts across unrelated rooms.
- **Automatic abandoned-room cleanup**: `create_room()` opportunistically runs `cleanup_abandoned_rooms()`, deleting empty rooms and rooms idle for more than 2 hours so your 500 MB free database stays tiny.

Optional: If you want automatic hourly cleanup even when no rooms are created, enable `pg_cron` (Database → Extensions) and run:
```sql
select cron.schedule('cleanup-rooms', '0 * * * *', 'select public.cleanup_abandoned_rooms()');
```

---

## 7. Multi-Browser Testing Checklist

Before sharing with friends, test across 4 browser windows (use 2 normal + 2 incognito windows so each gets its own anonymous `auth.uid()`):

1. Create a **Public Room** in Window 1 and verify it appears automatically in **Public Rooms** in Window 2.
2. Create a **Private Room** with a password; verify it does **not** appear in Public Rooms, rejects wrong passwords, and accepts the right code + password.
3. Assign **Red Spymaster**, **Red Operative**, **Blue Spymaster**, **Blue Operative** and start the match.
4. Confirm **Spymasters** see colored key borders/tags while **Operatives** see neutral uncolored cards.
5. Submit a one-word clue, reveal a correct agent, reveal a neutral card (turn switches), and test both the **Assassin** loss and **all-agents** win conditions.
6. Close and reopen one player's tab — confirm they automatically reconnect to their active room and role.


### Updating an Existing Installation

If you already ran migrations 001–004 on your Supabase project, **do not rerun the old migrations**. Open Supabase Dashboard → SQL Editor → New query, copy the complete contents of `supabase/migrations/005_add_500_words.sql`, and click Run. Then verify with `select count(*) from public.words;` (expected: 800). Upload the updated project files to the existing GitHub repository; GitHub Pages will redeploy automatically.
