-- =============================================================================
--  Heaven To Earth — Cal.com booking webhook support
--  Run this AFTER supabase-schema.sql and supabase-packages.sql
--  (Supabase Dashboard -> SQL Editor -> New query -> Run).
--
--  What this adds:
--    * A unique key on bookings.external_ref so the same Cal.com booking
--      (BOOKING_CREATED -> BOOKING_PAID -> ...) never gets duplicated.
--    * An atomic counter to bump a package's claimed promo spots
--      (e.g. the free 30-min session, limited to 10).
--
--  The Edge Function writes with the SERVICE ROLE key, which bypasses RLS,
--  so no extra insert/update policy on `bookings` is required.
-- =============================================================================

-- 1) One row per Cal.com booking (uid). This MUST be a non-partial unique index:
--    the Edge Function upserts with `on_conflict=external_ref`, and PostgREST /
--    Postgres can only match an ON CONFLICT target to a *full* unique index (a
--    partial index with a WHERE clause is ignored, which produces the error
--    "there is no unique or exclusion constraint matching the ON CONFLICT
--    specification"). The Edge Function never inserts a NULL external_ref (it
--    returns early when a booking has no uid), and Postgres treats NULLs as
--    distinct anyway, so a plain unique index is safe.
drop index if exists public.bookings_external_ref_key;
create unique index if not exists bookings_external_ref_key
  on public.bookings (external_ref);

-- 2) Atomically increment a package's claimed spots (promo counter).
--    SECURITY DEFINER so it runs with the owner's rights regardless of caller.
create or replace function public.increment_package_claimed(p_slug text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.packages
     set spots_claimed = spots_claimed + 1
   where slug = p_slug;
$$;

-- 3) Give a promo spot back if a booking is cancelled (never goes below 0).
create or replace function public.decrement_package_claimed(p_slug text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.packages
     set spots_claimed = greatest(spots_claimed - 1, 0)
   where slug = p_slug;
$$;
