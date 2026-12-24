-- Vendors, trainers, accounts, training delivery, enquiries, evaluations and feedback.
-- Records are archived (archived_at), never deleted.

create table nexus.accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index accounts_name_key on nexus.accounts (lower(name));

create table nexus.account_aliases (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references nexus.accounts (id),
  alias text not null
);
create unique index account_aliases_alias_key on nexus.account_aliases (lower(alias));
create index account_aliases_account_idx on nexus.account_aliases (account_id);

create table nexus.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  specializations text[] not null default '{}',
  website text,
  notes text,
  archived_at timestamptz,
  created_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vendors_name_key on nexus.vendors (lower(name));

create table nexus.vendor_aliases (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references nexus.vendors (id),
  alias text not null
);
create unique index vendor_aliases_alias_key on nexus.vendor_aliases (lower(alias));
create index vendor_aliases_vendor_idx on nexus.vendor_aliases (vendor_id);

create table nexus.vendor_contacts (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references nexus.vendors (id),
  name text not null,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text,
  designation text,
  is_primary boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vendor_contacts_email_key on nexus.vendor_contacts (vendor_id, lower(email));
create unique index vendor_contacts_primary_key on nexus.vendor_contacts (vendor_id)
  where is_primary and archived_at is null;

create table nexus.trainers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  trainer_type text not null check (trainer_type in ('internal', 'external')),
  employee_id text,
  email text,
  profile_summary text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index trainers_employee_key on nexus.trainers (employee_id) where employee_id is not null;

create table nexus.trainer_aliases (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references nexus.trainers (id),
  alias text not null
);
create index trainer_aliases_trainer_idx on nexus.trainer_aliases (trainer_id);

create table nexus.vendor_trainers (
  vendor_id uuid not null references nexus.vendors (id),
  trainer_id uuid not null references nexus.trainers (id),
  primary key (vendor_id, trainer_id)
);
create index vendor_trainers_trainer_idx on nexus.vendor_trainers (trainer_id);

-- Source statuses are kept as written; status_key only groups spelling variants.
create table nexus.training_statuses (
  key text primary key,
  label text not null,
  is_open boolean not null,
  sort_order int not null
);
insert into nexus.training_statuses values
  ('wip', 'WIP', true, 1), ('scheduled', 'Scheduled', true, 2), ('ongoing', 'On Going', true, 3),
  ('completed', 'Completed', false, 4), ('cancelled', 'Cancelled', false, 5),
  ('on_hold', 'On Hold', true, 6), ('closed', 'Closed', false, 7);

create table nexus.training_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order int not null default 100
);
create unique index training_categories_name_key on nexus.training_categories (lower(name));

create table nexus.training_requirements (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references nexus.accounts (id),
  category_id uuid references nexus.training_categories (id),
  course_title text not null,
  topics text[] not null default '{}',
  trainer_profile text,
  received_month date check (extract(day from received_month) = 1),
  tentative_start date,
  tentative_end date,
  duration_hours numeric(7, 2) check (duration_hours >= 0),
  mode text,
  location text,
  participants int check (participants >= 0),
  lab_requirements text,
  additional_instructions text,
  source_status text,
  status_key text references nexus.training_statuses (key),
  handled_by text,
  remarks text,
  archived_at timestamptz,
  created_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index training_requirements_account_idx on nexus.training_requirements (account_id);
create index training_requirements_category_idx on nexus.training_requirements (category_id);
create index training_requirements_status_idx on nexus.training_requirements (status_key);

create table nexus.training_batches (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid references nexus.training_requirements (id),
  account_id uuid references nexus.accounts (id),
  category_id uuid references nexus.training_categories (id),
  vendor_id uuid references nexus.vendors (id),
  course_title text not null,
  batch_label text,
  training_type text,
  sub_category text,
  unit text,
  mode text,
  location text,
  region text,
  trainer_type text,
  start_date date,
  end_date date,
  start_date_text text,
  end_date_text text,
  start_time_text text,
  end_time_text text,
  date_quality text not null default 'missing'
    check (date_quality in ('exact', 'month_only', 'missing', 'suspect')),
  duration_hours numeric(7, 2) check (duration_hours >= 0),
  handled_by text,
  nominated int check (nominated >= 0),
  attended int check (attended >= 0),
  sessions_planned int,
  min_sessions int,
  source_status text,
  status_key text references nexus.training_statuses (key),
  remarks text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_quality <> 'exact'
         or (start_date is not null and end_date is not null and end_date >= start_date))
);
create index training_batches_requirement_idx on nexus.training_batches (requirement_id);
create index training_batches_account_idx on nexus.training_batches (account_id);
create index training_batches_category_idx on nexus.training_batches (category_id);
create index training_batches_vendor_idx on nexus.training_batches (vendor_id);
create index training_batches_status_idx on nexus.training_batches (status_key);
create index training_batches_dates_idx on nexus.training_batches (start_date, end_date);

create table nexus.batch_trainers (
  batch_id uuid not null references nexus.training_batches (id),
  trainer_id uuid not null references nexus.trainers (id),
  primary key (batch_id, trainer_id)
);
create index batch_trainers_trainer_idx on nexus.batch_trainers (trainer_id);

create table nexus.training_sessions (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references nexus.training_batches (id),
  session_date date not null,
  unique (batch_id, session_date)
);

create table nexus.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references nexus.training_sessions (id),
  employee_id text not null,
  employee_name text,
  source_value text not null,
  is_present boolean,
  unique (session_id, employee_id)
);

create table nexus.vendor_enquiries (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references nexus.training_requirements (id),
  mode text not null check (mode in ('group', 'individual')),
  subject text not null,
  body text not null,
  created_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vendor_enquiries_requirement_idx on nexus.vendor_enquiries (requirement_id);

create table nexus.enquiry_recipients (
  id uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references nexus.vendor_enquiries (id),
  contact_id uuid not null references nexus.vendor_contacts (id),
  subject text,
  body text,
  marked_sent_at timestamptz,
  replied_at timestamptz,
  unique (enquiry_id, contact_id),
  check (replied_at is null or marked_sent_at is not null)
);
create index enquiry_recipients_contact_idx on nexus.enquiry_recipients (contact_id);

create table nexus.vendor_quotations (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references nexus.vendors (id),
  enquiry_id uuid references nexus.vendor_enquiries (id),
  requirement_id uuid references nexus.training_requirements (id),
  course_title text not null,
  rate_per_hour numeric(14, 2) check (rate_per_hour >= 0),
  lab_cost numeric(14, 2) check (lab_cost >= 0),
  total_cost numeric(14, 2) check (total_cost >= 0),
  currency text not null default 'INR' check (currency in ('INR', 'USD')),
  quoted_on date,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vendor_quotations_vendor_idx on nexus.vendor_quotations (vendor_id);
create index vendor_quotations_enquiry_idx on nexus.vendor_quotations (enquiry_id);
create index vendor_quotations_requirement_idx on nexus.vendor_quotations (requirement_id);

create table nexus.commercial_records (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references nexus.training_batches (id),
  vendor_id uuid references nexus.vendors (id),
  cost_per_hour numeric(14, 2) check (cost_per_hour >= 0),
  total_cost numeric(14, 2) check (total_cost >= 0),
  currency text not null default 'INR' check (currency in ('INR', 'USD')),
  source_text text,
  pr_number text,
  po_number text,
  grn_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index commercial_records_batch_idx on nexus.commercial_records (batch_id);
create index commercial_records_vendor_idx on nexus.commercial_records (vendor_id);

create table nexus.trainer_evaluations (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid references nexus.trainers (id),
  vendor_id uuid references nexus.vendors (id),
  course_title text not null,
  vendor_name text not null,
  trainer_name text not null,
  evaluated_on date not null,
  mode text not null default 'over_phone'
    check (mode in ('over_phone', 'in_person', 'questionnaire')),
  delivered_overseas boolean,
  available_on_dates boolean,
  trainer_remarks text,
  vendor_remarks text,
  decision text check (decision in ('approve', 'reject', 'hold')),
  decision_reason text,
  created_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index trainer_evaluations_trainer_idx on nexus.trainer_evaluations (trainer_id);
create index trainer_evaluations_vendor_idx on nexus.trainer_evaluations (vendor_id);

create table nexus.evaluation_ratings (
  evaluation_id uuid not null references nexus.trainer_evaluations (id),
  parameter_no int not null check (parameter_no between 1 and 8),
  rating text check (rating in ('5', '4', '3', '1', 'NA')),
  remarks text,
  primary key (evaluation_id, parameter_no)
);

create table nexus.evaluation_evaluators (
  evaluation_id uuid not null references nexus.trainer_evaluations (id),
  position int not null check (position between 1 and 3),
  name text not null,
  email text not null,
  primary key (evaluation_id, position)
);

create table nexus.training_feedback (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references nexus.training_batches (id),
  entry_mode text not null check (entry_mode in ('manual', 'smart', 'forms')),
  course_title text not null,
  trainer_name text,
  start_date date,
  end_date date,
  participants int check (participants >= 0),
  score_admin numeric(4, 2) check (score_admin between 0 and 5),
  score_material numeric(4, 2) check (score_material between 0 and 5),
  score_trainer numeric(4, 2) check (score_trainer between 0 and 5),
  score_overall numeric(4, 2) check (score_overall between 0 and 5),
  comments text[] not null default '{}',
  prepared_by text not null,
  prepared_on date not null,
  missing_fields_confirmed text[] not null default '{}',
  created_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (entry_mode = 'manual' or batch_id is not null)
);
create index training_feedback_batch_idx on nexus.training_feedback (batch_id);

create table nexus.feedback_responses (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references nexus.training_batches (id),
  feedback_id uuid references nexus.training_feedback (id),
  external_id text unique,
  answers jsonb not null,
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);
create index feedback_responses_batch_idx on nexus.feedback_responses (batch_id);
create index feedback_responses_feedback_idx on nexus.feedback_responses (feedback_id);
