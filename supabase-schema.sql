-- Bitcoin Rider — shared leaderboard schema
-- Run this in the Supabase SQL editor (Dashboard → SQL Editor → New query).

create table public.scores (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  initials    text not null check (initials ~ '^[A-Z0-9]{3}$'),
  score       integer not null check (score >= 0 and score < 1000000),
  period      text not null check (period in ('3M', '6M', '1Y', 'ALL')),
  time_ms     integer not null check (time_ms > 0 and time_ms < 7200000),
  flips       integer not null default 0 check (flips >= 0 and flips < 1000),
  finished    boolean not null default false,
  -- light anti-cheat: you can't bank huge points in seconds
  constraint score_rate check (score <= 1000 + time_ms / 5)
);

create index scores_period_score_idx on public.scores (period, score desc);

alter table public.scores enable row level security;

create policy "anyone can read scores"
  on public.scores for select
  using (true);

create policy "anyone can submit a score"
  on public.scores for insert
  with check (true);

-- No update/delete policies: rows are immutable from the anon key.
