-- Esquema local de preparação para a Área do Cliente.
-- Não executar nem publicar sem criar a base D1 e configurar o Worker.

CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT UNIQUE COLLATE NOCASE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE client_sessions (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX client_sessions_client_id ON client_sessions(client_id);
CREATE INDEX client_sessions_expires_at ON client_sessions(expires_at);

CREATE TABLE client_tracks (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('start', 'mix', 'master')),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid')),
  amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0 AND paid_cents <= amount_cents),
  payment_url TEXT,
  samply_url TEXT,
  category TEXT NOT NULL DEFAULT 'mix-master' CHECK (category IN ('mix-master', 'recording')),
  requested_service TEXT,
  master_finalized INTEGER NOT NULL DEFAULT 0 CHECK (master_finalized IN (0, 1)),
  source_track_id TEXT,
  client_plan_id TEXT REFERENCES client_monthly_plans(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX client_tracks_client_id ON client_tracks(client_id);

CREATE TABLE client_track_versions (
  id TEXT PRIMARY KEY,
  track_id TEXT NOT NULL REFERENCES client_tracks(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  created_by TEXT NOT NULL CHECK (created_by IN ('client', 'admin')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX client_track_versions_track_id ON client_track_versions(track_id, created_at DESC);

CREATE TABLE client_track_comments (
  id TEXT PRIMARY KEY,
  track_id TEXT NOT NULL REFERENCES client_tracks(id) ON DELETE CASCADE,
  version_id TEXT REFERENCES client_track_versions(id) ON DELETE SET NULL,
  author_type TEXT NOT NULL CHECK (author_type IN ('client', 'admin')),
  body TEXT NOT NULL,
  position_seconds INTEGER NOT NULL DEFAULT 0 CHECK (position_seconds >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX client_track_comments_track_id ON client_track_comments(track_id, created_at DESC);
CREATE INDEX client_track_comments_version_id ON client_track_comments(version_id, position_seconds, created_at);

CREATE TABLE client_bookings (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  service TEXT NOT NULL,
  starts_at TEXT,
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid')),
  amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0 AND paid_cents <= amount_cents),
  payment_url TEXT,
  appointment_id TEXT,
  plan_cycle_id TEXT REFERENCES client_plan_cycles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX client_bookings_client_id ON client_bookings(client_id);

CREATE TABLE studio_appointments (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
  guest_name TEXT,
  guest_phone TEXT,
  guest_email TEXT,
  service TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
  amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid')),
  payment_url TEXT,
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0 AND paid_cents <= amount_cents),
  notes TEXT,
  client_plan_id TEXT REFERENCES client_monthly_plans(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (ends_at > starts_at),
  CHECK (client_id IS NOT NULL OR guest_name IS NOT NULL)
);

CREATE INDEX studio_appointments_starts_at ON studio_appointments(starts_at);
CREATE INDEX studio_appointments_client_id ON studio_appointments(client_id);
CREATE UNIQUE INDEX client_bookings_appointment_unique ON client_bookings(appointment_id) WHERE appointment_id IS NOT NULL;

CREATE TABLE google_calendar_connection (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  calendar_id TEXT,
  calendar_name TEXT,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE studio_appointments ADD COLUMN google_event_id TEXT;
CREATE UNIQUE INDEX studio_appointments_google_event_id ON studio_appointments(google_event_id) WHERE google_event_id IS NOT NULL;

CREATE TABLE client_audit_log (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE artist_profiles (
  client_id TEXT PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  artist_name TEXT NOT NULL,
  image TEXT,
  bio TEXT,
  instagram TEXT,
  youtube TEXT,
  spotify TEXT,
  apple_music TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX artist_profiles_artist_name ON artist_profiles(artist_name COLLATE NOCASE);

CREATE TABLE client_monthly_plans (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  starts_on TEXT NOT NULL,
  monthly_fee_cents INTEGER NOT NULL CHECK (monthly_fee_cents >= 0),
  monthly_rental_minutes INTEGER NOT NULL CHECK (monthly_rental_minutes >= 0),
  monthly_mix_credits INTEGER NOT NULL CHECK (monthly_mix_credits >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX client_monthly_plans_one_active_per_client
  ON client_monthly_plans(client_id) WHERE status = 'active';

CREATE TABLE client_plan_cycles (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES client_monthly_plans(id) ON DELETE CASCADE,
  cycle_start TEXT NOT NULL,
  due_on TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0 AND paid_cents <= amount_cents),
  rental_minutes INTEGER NOT NULL CHECK (rental_minutes >= 0),
  mix_credits INTEGER NOT NULL CHECK (mix_credits >= 0),
  payment_url TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (plan_id, cycle_start)
);

CREATE INDEX client_plan_cycles_plan_cycle ON client_plan_cycles(plan_id, cycle_start);

CREATE TABLE client_plan_hour_adjustments (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES client_monthly_plans(id) ON DELETE CASCADE,
  minutes_delta INTEGER NOT NULL CHECK (minutes_delta != 0),
  reason TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX client_plan_hour_adjustments_plan ON client_plan_hour_adjustments(plan_id, created_at DESC);

CREATE TABLE client_plan_mix_usages (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES client_monthly_plans(id) ON DELETE CASCADE,
  track_id TEXT,
  track_title TEXT NOT NULL,
  credits INTEGER NOT NULL DEFAULT 1 CHECK (credits > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX client_plan_mix_usages_track ON client_plan_mix_usages(track_id) WHERE track_id IS NOT NULL;
CREATE INDEX client_plan_mix_usages_plan ON client_plan_mix_usages(plan_id, created_at DESC);
