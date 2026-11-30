-- How the CQC Well-led exit popup performs. Anonymous: a random id per browser visit and a page path. No personal data.
create table if not exists exit_popup_events (
  id          uuid primary key default gen_random_uuid(),
  popup       text not null default 'well_led_demo',
  event       text not null,
  sid         text not null,
  page        text not null default '',
  topic       text not null default '',
  device      text not null default 'desktop',
  trigger     text not null default 'mouse',
  secs        integer not null default 0,
  internal    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists exit_popup_events_created_idx on exit_popup_events (created_at);
create index if not exists exit_popup_events_sid_idx on exit_popup_events (sid);
alter table exit_popup_events enable row level security;   -- only the API's service role may read or write it
