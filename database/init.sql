-- ===========================================================================
-- SAATHI — clinic schema (PostgreSQL 16 / Supabase)
--
-- Applied by:
--   * docker-compose `db` service  -> /docker-entrypoint-initdb.d/init.sql
--   * Supabase SQL editor          -> paste this whole file and run
--
-- Safe to run twice: every statement is idempotent (IF NOT EXISTS / ON CONFLICT).
-- Times are IST wall-clock (open_time/close_time/slot_time); every timestamp
-- column is TIMESTAMPTZ stored in UTC, formatted for IST in the app.
-- ===========================================================================

-- `gen_random_uuid()` is built into PostgreSQL 13+, so no pgcrypto extension is
-- required (Supabase's linter and the docker image both have it in pg_catalog).

-- ---------------------------------------------------------------------------
-- 1. patients
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patients (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_code       VARCHAR(20)  NOT NULL UNIQUE,          -- 'SAATHI-4821'
    full_name       VARCHAR(120) NOT NULL,
    phone           VARCHAR(20)  NOT NULL,
    preferred_lang  VARCHAR(10)  NOT NULL DEFAULT 'hi-en',
    last_city       VARCHAR(80),
    consent_at      TIMESTAMPTZ,
    anonymized_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_patients_phone_name UNIQUE (phone, full_name)
);

CREATE INDEX IF NOT EXISTS idx_patients_phone ON patients (phone);

-- ---------------------------------------------------------------------------
-- 2. doctors
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS doctors (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email                 VARCHAR(150) NOT NULL UNIQUE,
    full_name             VARCHAR(120) NOT NULL,
    clinic_name           VARCHAR(160) NOT NULL,
    specialization        VARCHAR(100) NOT NULL,
    city                  VARCHAR(80)  NOT NULL,
    pincode               VARCHAR(12)  NOT NULL,
    address               TEXT         NOT NULL,
    google_maps_url       TEXT,
    consultation_fee      INTEGER      NOT NULL DEFAULT 500 CHECK (consultation_fee >= 0),
    booking_mode          VARCHAR(20)  NOT NULL DEFAULT 'TOKEN'
                          CHECK (booking_mode IN ('TOKEN', 'APPOINTMENT')),
    working_days          TEXT[]       NOT NULL
                          DEFAULT ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'],
    open_time             TIME         NOT NULL DEFAULT '09:00',
    close_time            TIME         NOT NULL DEFAULT '18:00',
    avg_consult_minutes   INTEGER      NOT NULL DEFAULT 15
                          CHECK (avg_consult_minutes BETWEEN 5 AND 120),
    is_accepting_bookings BOOLEAN      NOT NULL DEFAULT TRUE,
    current_serving_token INTEGER      NOT NULL DEFAULT 0 CHECK (current_serving_token >= 0),
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_doctors_city ON doctors (city, specialization);

-- ---------------------------------------------------------------------------
-- 3. bookings  (TOKEN and APPOINTMENT share one table)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bookings (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id        UUID NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
    doctor_id         UUID NOT NULL REFERENCES doctors (id) ON DELETE CASCADE,
    booking_date      DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
    booking_type      VARCHAR(20) NOT NULL CHECK (booking_type IN ('TOKEN', 'APPOINTMENT')),
    source            VARCHAR(20) NOT NULL
                      CHECK (source IN ('ONLINE_VOICE', 'ONLINE_TEXT', 'OFFLINE_QR')),
    token_number      INTEGER CHECK (token_number > 0),
    slot_time         TIME,
    symptoms_summary  TEXT,
    status            VARCHAR(20) NOT NULL DEFAULT 'CONFIRMED'
                      CHECK (status IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    attendee_name     VARCHAR(120),                        -- walk-in booked for someone else
    booked_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    checked_in_at     TIMESTAMPTZ,
    called_at         TIMESTAMPTZ,                          -- drives the chair timer
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- The token queue is the one thing that must never duplicate. Two walk-ins
    -- at the same second collide here; the API retries on unique violation.
    CONSTRAINT uq_bookings_token UNIQUE (doctor_id, booking_date, token_number),

    -- A booking is exactly one shape: token + no slot, or slot (+ token for the
    -- daily queue order in appointment clinics).
    CONSTRAINT ck_bookings_shape CHECK (
        (booking_type = 'TOKEN'      AND token_number IS NOT NULL)
     OR (booking_type = 'APPOINTMENT' AND slot_time    IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_bookings_doctor_date ON bookings (doctor_id, booking_date);
CREATE INDEX IF NOT EXISTS idx_bookings_patient     ON bookings (patient_id, booking_date DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_status      ON bookings (doctor_id, status);

-- An appointment slot can only be held once per doctor per day. Partial, so the
-- SEQ of NULL slot_time rows on token bookings never collide.
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_slot
    ON bookings (doctor_id, booking_date, slot_time)
 WHERE booking_type = 'APPOINTMENT' AND status <> 'CANCELLED';

-- ---------------------------------------------------------------------------
-- 4. call_transcripts  (what the doctor sees under "Patients & Calls")
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS call_transcripts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id          UUID NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
    doctor_id           UUID REFERENCES doctors (id) ON DELETE SET NULL,
    booking_id          UUID REFERENCES bookings (id) ON DELETE SET NULL,
    messages            JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{role,text,lang,ts}]
    summary             TEXT,
    emergency_triggered BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at          TIMESTAMPTZ,                         -- 30-day retention claim
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transcripts_patient ON call_transcripts (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transcripts_booking ON call_transcripts (booking_id);

-- ---------------------------------------------------------------------------
-- 5. Row Level Security
--
-- The API connects as the table owner (postgres), which bypasses RLS, so this
-- costs nothing at runtime. It keeps the Supabase auto-generated REST API
-- (anon key) closed until someone deliberately writes policies. If you ever call
-- Supabase from the browser, add policies here instead of disabling this.
-- ---------------------------------------------------------------------------
ALTER TABLE patients        ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctors         ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings        ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_transcripts ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 6. Seed: six realistic clinics across Jaipur + Delhi
--    (stable UUIDs — the demo login and the seed data reference them)
-- ---------------------------------------------------------------------------
INSERT INTO doctors (
    id, email, full_name, clinic_name, specialization, city, pincode, address,
    google_maps_url, consultation_fee, booking_mode, working_days,
    open_time, close_time, avg_consult_minutes, current_serving_token
)
VALUES
  ('11111111-1111-1111-1111-111111111101', 'dr.mahesh@saathi.demo', 'Dr. Mahesh Sharma',
   'Sharma Family Clinic', 'General Physician', 'Jaipur', '302001',
   'MI Road, Near Panch Batti, Jaipur',
   'https://maps.google.com/?q=MI+Road+Panch+Batti+Jaipur',
   300, 'TOKEN', ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'], '09:00', '20:00', 10, 3),

  ('11111111-1111-1111-1111-111111111102', 'dr.nishant@saathi.demo', 'Dr. Nishant Kothari',
   'Kothari Dental Studio', 'Dentist', 'Jaipur', '302015',
   'Tonk Road, Malviya Nagar, Jaipur',
   'https://maps.google.com/?q=Malviya+Nagar+Tonk+Road+Jaipur',
   500, 'APPOINTMENT', ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'], '10:00', '19:00', 30, 0),

  ('11111111-1111-1111-1111-111111111103', 'dr.priya@saathi.demo', 'Dr. Priya Verma',
   'Verma Heart & Care', 'Cardiologist', 'Jaipur', '302018',
   'Vaishali Nagar, Jaipur',
   'https://maps.google.com/?q=Vaishali+Nagar+Jaipur',
   800, 'APPOINTMENT', ARRAY['Mon','Tue','Wed','Thu','Fri'], '10:00', '17:00', 20, 0),

  ('11111111-1111-1111-1111-111111111104', 'dr.arjun@saathi.demo', 'Dr. Arjun Mehta',
   'Mehta Skin Clinic', 'Dermatologist', 'Delhi', '110001',
   'Connaught Place, Block B, New Delhi',
   'https://maps.google.com/?q=Connaught+Place+Block+B+New+Delhi',
   700, 'APPOINTMENT', ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'], '10:00', '18:00', 20, 0),

  ('11111111-1111-1111-1111-111111111105', 'dr.sunita@saathi.demo', 'Dr. Sunita Rao',
   'Rao General Hospital', 'General Physician', 'Delhi', '110016',
   'Hauz Khas, New Delhi',
   'https://maps.google.com/?q=Hauz+Khas+New+Delhi',
   400, 'TOKEN', ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], '08:30', '21:00', 10, 5),

  ('11111111-1111-1111-1111-111111111106', 'dr.kabir@saathi.demo', 'Dr. Kabir Jain',
   'Jain Child Care', 'Pediatrician', 'Jaipur', '302004',
   'Raja Park, Jaipur',
   'https://maps.google.com/?q=Raja+Park+Jaipur',
   450, 'TOKEN', ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'], '09:00', '19:00', 12, 2)
ON CONFLICT (email) DO NOTHING;

-- Verify after running:
--   SELECT full_name, city, booking_mode, current_serving_token
--     FROM doctors ORDER BY city, full_name;
-- Expect: 6 rows (4 Jaipur, 2 Delhi).
