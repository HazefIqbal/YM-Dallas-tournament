-- NYE Bash 2026: one event with two unpublished tournaments. Run once after the migration.
-- The first game is at 1:00 AM on January 1, the night of the event.
with e as (
  insert into public.events (name, tagline, event_date, location, featured)
  values ('NYE Bash', 'Two courts. Two trophies. One night.', '2026-12-31', 'EPIC', true)
  returning id
)
insert into public.tournaments (event_id, slug, name, sport, starts_at, courts, format)
select e.id, x.slug, x.name, x.sport, timestamp '2027-01-01 01:00' at time zone 'America/Chicago', x.courts, 'double'
from e, (values
  ('nye-soccer', 'NYE Soccer', 'soccer', array['Soccer court']),
  ('nye-basketball', 'NYE Basketball', 'basketball', array['Half court A', 'Half court B'])
) as x(slug, name, sport, courts);
