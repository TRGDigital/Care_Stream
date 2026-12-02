-- Policy testing, redesigned: a policy is tested against the DUTIES a policy of its type must state, each tied to the exact
-- wording of a regulation record. One fixed list per policy type, approved by the platform owner. Safe to run more than once.
create table if not exists public.policy_duties (
  id             uuid primary key default gen_random_uuid(),
  policy_type    text not null,                       -- key from POLICY_TYPES (falls, safeguarding, medication ...)
  regulation_key text not null,                       -- external_regulations.reference_key
  text           text not null,                       -- what the policy must say, one action or fact
  source_label   text not null default '',            -- the regulation's official name
  source_url     text not null default '',
  source_text    text not null default '',            -- the regulation wording this duty rests on, copied from the record
  status         text not null default 'draft',       -- draft | approved
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists policy_duties_type on public.policy_duties (policy_type, status);
alter table public.policy_duties enable row level security;   -- API only (service role)

-- Which regulations have been read, in full, for which policy type (so "every regulation was read" can be shown, and a re-run skips them).
create table if not exists public.policy_duty_reads (
  policy_type    text not null,
  regulation_key text not null,
  read_at        timestamptz not null default now(),
  duties_made    int not null default 0,
  primary key (policy_type, regulation_key)
);
alter table public.policy_duty_reads enable row level security;   -- API only (service role)
