-- event_date was a DATE, which drops the time of day: scheduling the
-- tournament for "Dec 30, 6:00 PM" stored 2026-12-30 and it went live at
-- midnight UTC (the evening before, in US time zones). Store the full instant.
-- Safe to run more than once.
ALTER TABLE public.tournament
  ALTER COLUMN event_date TYPE TIMESTAMPTZ
  USING event_date::timestamptz;
