-- The home page policy check: one policy checked for a visitor with no account.
-- Findings stay hidden until the visitor creates an account. Policy text is erased when the check ends.
create table if not exists policy_check_trials (
  id            uuid primary key default gen_random_uuid(),
  token         text not null unique,
  setting       text not null,
  policy_name   text not null default '',
  text_body     text,
  status        text not null default 'running',
  plan          jsonb not null default '[]',
  state         jsonb not null default '{}',
  counts        jsonb not null default '{}',
  result        jsonb not null default '{}',
  ip_hash       text not null default '',
  locked_at     timestamptz,
  tenant_id     uuid,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz,
  claimed_at    timestamptz
);
create index if not exists policy_check_trials_created_idx on policy_check_trials (created_at);
create index if not exists policy_check_trials_ip_idx on policy_check_trials (ip_hash, created_at);
alter table policy_check_trials enable row level security;   -- the API uses the service role; nothing else may read this table
