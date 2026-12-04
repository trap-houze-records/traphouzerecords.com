ALTER TABLE client_tracks ADD COLUMN master_finalized INTEGER NOT NULL DEFAULT 0 CHECK (master_finalized IN (0, 1));
