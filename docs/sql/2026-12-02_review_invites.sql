-- Reviews: the email sequence that asks account holders for a review, and the reviews they leave.
-- One row per person asked (their email is unique). The sequence stops when status leaves 'active':
--   finished (all three emails sent, no reply), reviewed (they sent a review), unsubscribed (they asked us to stop), stopped (set by hand).
-- A review sits in approval = 'pending' until Len approves it in Platform > Reviews; only 'approved' rows
-- with consent = true can ever appear on the site.
create table if not exists public.review_invites (
  id           uuid primary key default gen_random_uuid(),
  token        text not null unique default replace(gen_random_uuid()::text, '-', ''),
  email        text not null,
  name         text,
  org          text,
  tenant_id    text,
  source       text not null default 'account',      -- account | purchase
  status       text not null default 'active',       -- active | reviewed | unsubscribed | stopped | finished
  step         int  not null default 0,              -- emails sent so far (0 to 3)
  next_at      timestamptz,                          -- when the next email is due
  last_sent_at timestamptz,
  created_at   timestamptz not null default now(),
  -- the review itself
  submitted_at timestamptz,
  rating       int,
  body         text,
  display_name text,
  setting      text,
  consent      boolean not null default false,
  approval     text,                                 -- null until submitted, then pending | approved | hidden
  shown_body   text,                                 -- Len's edit of the wording, if any (the original stays in body)
  shown_name   text,
  approved_at  timestamptz
);
create unique index if not exists review_invites_email_key on public.review_invites (lower(email));
create index if not exists review_invites_due on public.review_invites (next_at) where status = 'active';
create index if not exists review_invites_approval on public.review_invites (approval, submitted_at desc);
alter table public.review_invites enable row level security;   -- API only (service role); no public policies
