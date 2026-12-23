/**
 * Cards Games Hub — Frontend Configuration (GitHub Pages + Supabase Free Tier)
 *
 * SECURITY:
 * Only put your Supabase Project URL and PUBLISHABLE / ANON key here.
 * NEVER put the `service_role` secret key in frontend files or GitHub!
 * Strict Row Level Security (RLS) + SECURITY DEFINER RPC functions protect
 * private rooms, passwords, and Codenames secret answer keys.
 */
window.HUB_CONFIG = {
  APP_NAME: 'Cards Games Hub',
  VERSION: '2.0.0',

  // Replace these two values from Supabase Dashboard -> Settings -> API
  SUPABASE_URL: 'https://fkhvkffoorvhmtchvira.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_LqJXiMEgqUTHO3ubdCWaXg_OgsJRaWY',

  // Throttle public room list fallback refresh (ms) to save free-tier bandwidth
  PUBLIC_ROOMS_REFRESH_MS: 18000,
};
