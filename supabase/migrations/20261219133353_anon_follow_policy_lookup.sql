-- The public-profile SELECT policy checks follow edges for private profiles.
-- Granting table-level SELECT lets PostgreSQL evaluate that RLS subquery; the
-- table's authenticated-only RLS policies still return no rows to anon.
GRANT SELECT ON TABLE public.vybe_follows TO anon;
