-- Exit popup: record how far a visitor got in the form (field names only, never what was typed).
-- Run once in the Supabase SQL editor for the CareStream project BEFORE (or just after) the API deploy.
-- The API works without it: if the column is missing it saves the event without the detail.
alter table exit_popup_events add column if not exists detail text not null default '';
