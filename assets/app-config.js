/*
 * Heaven To Earth Christian Counseling — Frontend configuration.
 *
 * Fill these two values from your Supabase project:
 *   Supabase Dashboard  ->  Project Settings  ->  API
 *     - Project URL            -> SUPABASE_URL
 *     - Project API key (anon / publishable) -> SUPABASE_ANON_KEY
 *
 * NOTE: The "anon" (publishable) key is designed to be public and safe to ship
 * in the browser AS LONG AS Row Level Security (RLS) is enabled on your tables.
 * NEVER put the "service_role" key here — it bypasses RLS and must stay secret.
 *
 * Run supabase-schema.sql in the Supabase SQL editor before going live so the
 * tables and security policies exist.
 */
window.H2E_CONFIG = {
  SUPABASE_URL: 'https://seoezivaclkommxcasvv.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_GJ3XGmr9cwYQFpcgZFeNEQ_2JxGsY39',

  /* General "Book Session" buttons (site nav + hero CTAs) open this Cal.com
   * page, which lists every event type. Per-package buttons on packages.html
   * use their own cal_link set in the dashboard.
   * At client handoff, change ONLY this to the client's Cal.com page.
   * Leave empty ('') to fall back to coming-soon.html. */
  PRIMARY_CAL_LINK: 'https://cal.com/drchristinablake',
};

/* Creates a shared Supabase client (or null if not configured yet). */
window.getSupabaseClient = function getSupabaseClient() {
  var cfg = window.H2E_CONFIG || {};
  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
  if (!window.__h2eSupabase) {
    window.__h2eSupabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  }
  return window.__h2eSupabase;
};
