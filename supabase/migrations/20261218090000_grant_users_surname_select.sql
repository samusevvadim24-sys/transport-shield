-- The admin journal embeds examiner accounts from the browser client.
-- Extend the existing column-level read access on public.users so the
-- publishable role can read examiner surnames.
grant select (surname) on table public.users to anon, authenticated;
