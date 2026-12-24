-- What the AI answered about two trainings that may be one. The key is a hash of what both rows
-- say, so a changed row is looked at again. Only the server writes here.
create table nexus.duplicate_checks (
  pair_key text primary key,
  same boolean not null,
  checked_at timestamptz not null default now()
);
alter table nexus.duplicate_checks enable row level security;
create policy duplicate_checks_read on nexus.duplicate_checks for select to nexus_app
  using ((select nexus.can_read_training()));
grant select on nexus.duplicate_checks to nexus_app;
