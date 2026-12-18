-- Pin the search path on PULSE's two remaining trigger helpers (Supabase security advisor).
alter function pulse_private.touch_updated_at() set search_path = '';
alter function pulse_private.block_mutation() set search_path = '';
