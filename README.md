# Cards Games Hub — Online Multiplayer (GitHub Pages + Supabase Free Tier)

A modular, zero-cost real-time multiplayer card & word games hub hosted on **GitHub Pages** and powered by **Supabase Free Tier** (Anonymous Auth, PostgreSQL RPC functions, strict Row Level Security, and Realtime Presence + Broadcast).

No Oracle Cloud, no VPS, no Node.js server, and no paid hosting required.

---

## Architecture

- **Frontend (GitHub Pages)**: HTML5, CSS3, and modular Vanilla JavaScript (`frontend/`).

## Authentication

Cards Games Hub uses Supabase Email Authentication.

- Email/password registration is enabled.
- Email/password login is enabled.
- Anonymous sign-in is disabled.
- Each player has an individual account and profile.
- User authentication is managed by Supabase Auth.

### Supabase Configuration

Configure the frontend using:

`frontend/config.js`

Add your Supabase Project URL and Publishable key.

Never put the Supabase Service Role Key in frontend files or public repositories.

### Account Deletion

Account deletion is handled by the Supabase Edge Function:

`delete-account`

The function verifies the signed-in user before deleting their account.
- **Game Server Logic (PostgreSQL RPC)**: All room creation, password checks (`pgcrypto` bcrypt), team/role rules, clues, card reveals, turn switching, and win detection run inside `SECURITY DEFINER` PostgreSQL functions.
- **Secret Answer Key Security**: Codenames card colors are stored in `public.game_secrets` with **ALL privileges revoked** from `anon` and `authenticated`. `get_room_state()` returns unrevealed colors **only** to the team's Spymaster (or after the game ends).
- **Realtime Sync (Supabase Realtime)**:
  - **Presence** tracks live online players inside each room.
  - **Broadcast** sends lightweight `state_updated` pings (never secret keys!) to keep bandwidth well within free-tier quotas for **20–100 concurrent players**.

---

## Project Structure

```text
cards-games-hub/
├── .gitignore
├── README.md
├── docs/
│   └── SUPABASE_SETUP.md                 # Complete Supabase Free Tier + GitHub Pages guide
├── shared/
│   └── words.js                          # 300 unique bilingual { id, en, ar } word pairs
├── supabase/
│   ├── migrations/
│   │   ├── 001_initial_schema.sql        # Tables, indexes & strict RLS policies
│   │   └── 003_rpc_functions.sql         # Server-authoritative PostgreSQL RPC functions
│   └── seed/
│       └── 002_words_seed.sql            # Idempotent SQL seed for all 300 word pairs
└── frontend/
    ├── index.html                        # Clean SPA shell (loads @supabase/supabase-js@2)
    ├── config.js                         # Public SUPABASE_URL & SUPABASE_ANON_KEY only
    ├── assets/
    │   └── favicon.svg                   # Custom SVG logo
    ├── css/
    │   ├── variables.css                 # Theme design tokens
    │   ├── base.css                      # Layout, sidebar, RTL, ambient background
    │   ├── components.css                # Buttons, hero, game cards, modals, toasts
    │   ├── lobby.css                     # Public rooms & multiplayer lobby
    │   └── codenames.css                 # 5x5 board, animations, Spymaster key, history
    └── js/
        ├── i18n.js                       # Complete EN / AR UI translations
        ├── games-registry.js             # Modular game catalog (Codenames + 5 Coming Soon)
        ├── state.js                      # Local profile, sound & active session persistence
        ├── ui.js                         # Modals, toasts, clipboard, Web Audio cues
        ├── supabase-client.js            # Supabase Auth, RPC, Presence & Broadcast wrapper
        ├── games/
        │   └── codenames-view.js         # Codenames 5x5 board & controls
        └── app.js                        # Main router & view controllers
```

---

## Quick Setup

1. Create a free project on [Supabase](https://supabase.com/) (stay on the **Free** plan).
2. Enable **Anonymous Sign-Ins** under **Authentication → Providers → Anonymous**.
3. Open **SQL Editor** and run in order:
   1. `supabase/migrations/001_initial_schema.sql`
   2. `supabase/seed/002_words_seed.sql`
   3. `supabase/migrations/003_rpc_functions.sql`
   4. `supabase/migrations/004_accounts_friends_stats.sql` *(adds permanent accounts/profiles, friendships, presence, game stats/achievements, and friend invites)*
4. Copy your **Project URL** and **Publishable / `anon` key** into `frontend/config.js` (NEVER use the `service_role` key!).
5. Push to GitHub and enable **GitHub Pages** pointing to `/frontend`.

Full step-by-step details, RLS security checks, and free-tier quota optimization tips are in **[docs/SUPABASE_SETUP.md](./docs/SUPABASE_SETUP.md)**.
