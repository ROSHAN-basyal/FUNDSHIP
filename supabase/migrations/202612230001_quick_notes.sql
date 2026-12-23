-- Up to four short notes each person keeps for "What was it for?", as a JSON list.
-- NULL means they never changed them, so the app shows its own suggestions.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS quick_notes text;
