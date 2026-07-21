-- =============================================================================
--  Heaven To Earth Christian Counseling — Supabase schema
--  Run this once in your Supabase project: Dashboard -> SQL Editor -> New query.
--
--  Security model (client-side / no backend server):
--    * The public onboarding form uses the ANON key and may only INSERT.
--    * The admin dashboard requires an authenticated Supabase user to SELECT.
--    * The service_role key is never used in the browser.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) Client onboarding submissions (intake + all agreements + signatures)
-- ---------------------------------------------------------------------------
create table if not exists public.client_submissions (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  full_name   text,
  email       text,
  phone       text,
  payload     jsonb not null default '{}'::jsonb
);

create index if not exists client_submissions_created_at_idx
  on public.client_submissions (created_at desc);

alter table public.client_submissions enable row level security;

-- Anyone (anon) may submit the public onboarding form...
drop policy if exists "anon can insert submissions" on public.client_submissions;
create policy "anon can insert submissions"
  on public.client_submissions
  for insert
  to anon, authenticated
  with check (true);

-- ...but only signed-in admins may read/manage submissions.
drop policy if exists "authenticated can read submissions" on public.client_submissions;
create policy "authenticated can read submissions"
  on public.client_submissions
  for select
  to authenticated
  using (true);

drop policy if exists "authenticated can delete submissions" on public.client_submissions;
create policy "authenticated can delete submissions"
  on public.client_submissions
  for delete
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- 2) Bookings (populated later when Cal.com + Stripe are connected)
-- ---------------------------------------------------------------------------
create table if not exists public.bookings (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  client_name   text,
  email         text,
  phone         text,
  session_type  text,
  starts_at     timestamptz,
  ends_at       timestamptz,
  amount        numeric(10, 2),
  currency      text default 'usd',
  status        text default 'confirmed',
  external_ref  text,           -- Cal.com booking id / Stripe payment intent
  payload       jsonb default '{}'::jsonb
);

create index if not exists bookings_starts_at_idx on public.bookings (starts_at desc);

alter table public.bookings enable row level security;

drop policy if exists "authenticated can read bookings" on public.bookings;
create policy "authenticated can read bookings"
  on public.bookings
  for select
  to authenticated
  using (true);

-- =============================================================================
--  Create an admin login (so you can sign into the dashboard):
--    Supabase Dashboard -> Authentication -> Users -> Add user
--    (Recommended: turn OFF public sign-ups under Authentication -> Providers.)
-- =============================================================================
