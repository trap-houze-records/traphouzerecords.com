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

ALTER TABLE studio_appointments ADD COLUMN client_plan_id TEXT REFERENCES client_monthly_plans(id) ON DELETE SET NULL;
ALTER TABLE client_tracks ADD COLUMN client_plan_id TEXT REFERENCES client_monthly_plans(id) ON DELETE SET NULL;
ALTER TABLE client_bookings ADD COLUMN plan_cycle_id TEXT REFERENCES client_plan_cycles(id) ON DELETE SET NULL;

CREATE INDEX studio_appointments_client_plan ON studio_appointments(client_plan_id, starts_at);
CREATE INDEX client_tracks_client_plan ON client_tracks(client_plan_id, created_at);
CREATE INDEX client_bookings_plan_cycle ON client_bookings(plan_cycle_id);
