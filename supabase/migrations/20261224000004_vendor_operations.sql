-- Phase 2. Requirements often state duration and dates in words ("5 half days", "mid January").
-- Those words are kept as written instead of being turned into a guessed number or date.
alter table nexus.training_requirements
  add column duration_text text,
  add column dates_text text,
  add column intake_source text check (intake_source in ('manual', 'paste', 'upload'));

-- A new requirement can name an account that is not on file yet.
create policy accounts_intake on nexus.accounts for insert to nexus_app
  with check ((select nexus.has_permission('vendor_enquiry', 'create')));

create index training_requirements_created_idx on nexus.training_requirements (created_at desc);
create index vendor_enquiries_created_idx on nexus.vendor_enquiries (created_at desc);
