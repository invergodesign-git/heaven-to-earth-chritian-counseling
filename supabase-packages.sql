-- =============================================================================
--  Heaven To Earth — Packages & booking availability
--  Run this AFTER supabase-schema.sql (SQL Editor -> New query -> Run).
--
--  Lets the admin control, straight from the dashboard:
--    * A global "accept new bookings" switch (app_settings.bookings_open)
--    * Each package: show/hide (is_active) and open/close bookings (is_bookable)
--    * Price, duration, spots — all editable without touching code
--  The public site reads these (anon SELECT); only the admin can change them.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) Packages
-- ---------------------------------------------------------------------------
create table if not exists public.packages (
  id             uuid primary key default gen_random_uuid(),
  slug           text unique not null,
  name           text not null,
  category       text not null default 'single',   -- 'promo' | 'single' | 'multi'
  price          numeric(10, 2) not null default 0,
  price_label    text,                              -- optional override, e.g. 'Free'
  duration_minutes int,
  session_count  int default 1,
  per_session    numeric(10, 2),
  is_active      boolean not null default true,     -- show on the website
  is_bookable    boolean not null default true,     -- accept new bookings
  spots_limit    int,                               -- null = unlimited (promo = 10)
  spots_claimed  int not null default 0,
  sort_order     int not null default 0,
  cal_link       text,                              -- Cal.com link (used later)
  created_at     timestamptz not null default now()
);

alter table public.packages enable row level security;

drop policy if exists "public can read packages" on public.packages;
create policy "public can read packages"
  on public.packages for select
  to anon, authenticated using (true);

drop policy if exists "authenticated can manage packages" on public.packages;
create policy "authenticated can manage packages"
  on public.packages for all
  to authenticated using (true) with check (true);

-- ---------------------------------------------------------------------------
-- 2) App settings (key/value) — global booking switch etc.
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

alter table public.app_settings enable row level security;

drop policy if exists "public can read settings" on public.app_settings;
create policy "public can read settings"
  on public.app_settings for select
  to anon, authenticated using (true);

drop policy if exists "authenticated can write settings" on public.app_settings;
create policy "authenticated can write settings"
  on public.app_settings for all
  to authenticated using (true) with check (true);

-- ---------------------------------------------------------------------------
-- 3) Seed current packages (safe to re-run: on conflict do nothing)
-- ---------------------------------------------------------------------------
insert into public.packages
  (slug, name, category, price, price_label, duration_minutes, session_count, per_session, spots_limit, sort_order)
values
  ('free-30',          'Free 30-Minute Session', 'promo',  0,   'Free', 30, 1, null,   10, 1),
  ('consult-15',       '15-Minute Consultation', 'single', 30,  null,   15, 1, null,   null, 2),
  ('standalone',       'Standalone Session',     'single', 125, null,   50, 1, null,   null, 3),
  ('foundation-4',     'Healing & Clarity',      'multi',  450, null,   50, 4, 112.50, null, 4),
  ('growth-6',         'Healing in Motion',      'multi',  675, null,   50, 6, 112.50, null, 5),
  ('transformation-8', 'Renewed & Restored',     'multi',  880, null,   50, 8, 110.00, null, 6)
on conflict (slug) do nothing;

insert into public.app_settings (key, value)
values ('bookings_open', '{"open": true}'::jsonb)
on conflict (key) do nothing;
