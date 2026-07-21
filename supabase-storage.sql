-- =============================================================================
--  Heaven To Earth — Storage bucket for signed intake PDF packets
--  Run this in the Supabase SQL editor (once).
--
--  The client-forms wizard builds a combined PDF of all completed forms (with
--  signatures) and uploads it here. The dashboard + the onboarding email
--  Edge Function read it back via a short-lived signed URL.
-- =============================================================================

-- 1) Private bucket (never publicly listable — these are signed legal documents).
insert into storage.buckets (id, name, public)
values ('submissions', 'submissions', false)
on conflict (id) do nothing;

-- 2) Allow anonymous clients (public anon key) to upload a packet, but ONLY into
--    the `packets/` folder of this bucket. They cannot read, list, or overwrite.
drop policy if exists "anon upload intake packets" on storage.objects;
create policy "anon upload intake packets"
  on storage.objects for insert
  to anon
  with check (
    bucket_id = 'submissions'
    and (storage.foldername(name))[1] = 'packets'
  );

-- 3) Authenticated dashboard users can read the packets.
drop policy if exists "authenticated read intake packets" on storage.objects;
create policy "authenticated read intake packets"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'submissions');

-- NOTE: The Edge Function uses the service-role key, which bypasses RLS, so it
-- can always create signed URLs / download the file to attach it to the email.
