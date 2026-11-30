-- ===========================================================================
-- SAATHI — judge demo data (run AFTER init.sql, any day, as often as you like)
--
-- Everything is relative to *today in IST*, so the doctor dashboard, the queue
-- and the walk-in ticket screen all look alive during judging instead of empty.
--
-- Re-runnable: it deletes the demo patients first (CASCADE removes their
-- bookings and transcripts), then re-inserts them. Real data is untouched —
-- only `SAATHI-9001..9005` are managed here.
--
-- Usage:
--   Supabase : SQL editor -> paste -> run
--   Docker   : docker compose exec -T db psql -U saathi -d saathi < database/seed_demo.sql
-- ===========================================================================

BEGIN;

-- 1. Remove only the demo cohort (cascades bookings + transcripts).
DELETE FROM patients WHERE user_code IN ('SAATHI-9001','SAATHI-9002','SAATHI-9003','SAATHI-9004','SAATHI-9005');

-- 2. Demo patients — one is a returning patient with visit history.
INSERT INTO patients (id, user_code, full_name, phone, preferred_lang, last_city, created_at)
VALUES
  ('a0000000-0000-4000-8000-000000000001', 'SAATHI-9001', 'Aarav Gupta',  '9829012345', 'hi',    'Jaipur', now() - interval '95 days'),
  ('a0000000-0000-4000-8000-000000000002', 'SAATHI-9002', 'Meera Joshi',  '9829023456', 'en',    'Jaipur', now() - interval '60 days'),
  ('a0000000-0000-4000-8000-000000000003', 'SAATHI-9003', 'Rohan Singh',  '9829034567', 'hi-en', 'Jaipur', now() - interval '30 days'),
  ('a0000000-0000-4000-8000-000000000004', 'SAATHI-9004', 'Kavya Nair',   '9829045678', 'hi',    'Delhi',  now() - interval '12 days'),
  ('a0000000-0000-4000-8000-000000000005', 'SAATHI-9005', 'Imran Sheikh', '9829056789', 'hi-en', 'Delhi',  now() - interval '4 days');

-- 3. Dr. Mahesh Sharma — TOKEN clinic. Queue is at token 3 right now:
--    #1 #2 completed, #3 in the chair, #4 #5 waiting.
INSERT INTO bookings (
    id, patient_id, doctor_id, booking_date, booking_type, source,
    token_number, slot_time, symptoms_summary, status,
    booked_at, checked_in_at, called_at
)
VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   '11111111-1111-1111-1111-111111111101', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'TOKEN', 'OFFLINE_QR',
   1, NULL, 'bukhar aur sar dard, do din se', 'COMPLETED',
   now() - interval '70 minutes', now() - interval '62 minutes', now() - interval '55 minutes'),

  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002',
   '11111111-1111-1111-1111-111111111101', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'TOKEN', 'ONLINE_VOICE',
   2, NULL, 'khansi aur gale me dard, teen din', 'COMPLETED',
   now() - interval '52 minutes', NULL, now() - interval '35 minutes'),

  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003',
   '11111111-1111-1111-1111-111111111101', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'TOKEN', 'OFFLINE_QR',
   3, NULL, 'pet dard aur ulti, kal raat se', 'IN_PROGRESS',
   now() - interval '25 minutes', now() - interval '20 minutes', now() - interval '7 minutes'),

  ('b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001',
   '11111111-1111-1111-1111-111111111101', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'TOKEN', 'ONLINE_VOICE',
   4, NULL, 'follow-up, BP check karwana hai', 'CONFIRMED',
   now() - interval '18 minutes', NULL, NULL),

  ('b0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000004',
   '11111111-1111-1111-1111-111111111101', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'TOKEN', 'ONLINE_TEXT',
   5, NULL, 'haath par rash, khujli hoti hai', 'CONFIRMED',
   now() - interval '9 minutes', NULL, NULL);

-- 4. Dr. Nishant Kothari — APPOINTMENT clinic. Three slots taken, one in the chair.
INSERT INTO bookings (
    id, patient_id, doctor_id, booking_date, booking_type, source,
    token_number, slot_time, symptoms_summary, status,
    booked_at, checked_in_at, called_at
)
VALUES
  ('b0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000002',
   '11111111-1111-1111-1111-111111111102', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'APPOINTMENT', 'ONLINE_VOICE',
   NULL, '10:00', 'dant me dard, raat ko badh jata hai', 'COMPLETED',
   now() - interval '26 hours', now() - interval '145 minutes', now() - interval '130 minutes'),

  ('b0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000003',
   '11111111-1111-1111-1111-111111111102', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'APPOINTMENT', 'OFFLINE_QR',
   NULL, '11:00', 'root canal review', 'IN_PROGRESS',
   now() - interval '22 hours', now() - interval '18 minutes', now() - interval '11 minutes'),

  ('b0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000001',
   '11111111-1111-1111-1111-111111111102', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'APPOINTMENT', 'ONLINE_VOICE',
   NULL, '12:00', 'cleaning aur scaling', 'CONFIRMED',
   now() - interval '20 hours', NULL, NULL),

  ('b0000000-0000-4000-8000-000000000014', 'a0000000-0000-4000-8000-000000000004',
   '11111111-1111-1111-1111-111111111102', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'APPOINTMENT', 'ONLINE_TEXT',
   NULL, '12:30', 'brace consultation', 'CONFIRMED',
   now() - interval '16 hours', NULL, NULL);

-- 5. Queue counters must match the data above (otherwise the UI lies).
UPDATE doctors SET current_serving_token = 3
 WHERE id = '11111111-1111-1111-1111-111111111101';
UPDATE doctors SET current_serving_token = 0
 WHERE id = '11111111-1111-1111-1111-111111111102';
-- The other four seeded clinics have no demo bookings today; keep them coherent.
UPDATE doctors SET current_serving_token = 0
 WHERE id IN ('11111111-1111-1111-1111-111111111103',
              '11111111-1111-1111-1111-111111111104',
              '11111111-1111-1111-1111-111111111105',
              '11111111-1111-1111-1111-111111111106');

-- 6. Two saved calls: a normal booking, and one emergency (drives the red badge).
INSERT INTO call_transcripts (
    id, patient_id, doctor_id, booking_id, messages, summary, emergency_triggered, expires_at, created_at
)
VALUES
  ('c0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001',
   '11111111-1111-1111-1111-111111111101',
   'b0000000-0000-4000-8000-000000000001',
   jsonb_build_array(
     jsonb_build_object('role','assistant','text','Namaste Saathi mein aapka swagat hai. Aap kis doctor se milna chahte hain?','lang','hi-en','ts', to_jsonb(now() - interval '64 minutes')),
     jsonb_build_object('role','user','text','Bukhar hai do din se, Jaipur mein koi general physician chahiye.','lang','hi','ts', to_jsonb(now() - interval '63 minutes')),
     jsonb_build_object('role','assistant','text','Dr. Mahesh Sharma, Sharma Family Clinic, MI Road. Fee 300 rupaye, token system hai. Confirm karun?','lang','hi-en','ts', to_jsonb(now() - interval '63 minutes')),
     jsonb_build_object('role','user','text','Haan theek hai.','lang','hi','ts', to_jsonb(now() - interval '62 minutes')),
     jsonb_build_object('role','assistant','text','Aapka token number 1 hai. Clinic MI Road, Panch Batti ke paas hai.','lang','hi-en','ts', to_jsonb(now() - interval '62 minutes'))
   ),
   'Fever and headache for two days; booked token 1 with Dr. Mahesh Sharma.',
   FALSE, now() + interval '30 days', now() - interval '64 minutes'),

  ('c0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000002',
   '11111111-1111-1111-1111-111111111101',
   'b0000000-0000-4000-8000-000000000002',
   jsonb_build_array(
     jsonb_build_object('role','user','text','Seene mein dard ho raha hai aur saans lene mein takleef hai.','lang','hi','ts', to_jsonb(now() - interval '54 minutes')),
     jsonb_build_object('role','assistant','text','Yeh emergency ho sakti hai. Kripya turant 108 par call karein ya nazdeeki hospital ke emergency ward jayein.','lang','hi-en','ts', to_jsonb(now() - interval '54 minutes')),
     jsonb_build_object('role','user','text','Theek hai, main 108 par call karta hoon.','lang','hi','ts', to_jsonb(now() - interval '53 minutes'))
   ),
   'Chest pain with breathing difficulty; advised 108 / nearest ER. Token 2 also issued for follow-up.',
   TRUE, now() + interval '30 days', now() - interval '54 minutes');

COMMIT;

-- ---------------------------------------------------------------------------
-- Verify (expect: 5 today's bookings for Mahesh at tokens 1-5, 4 appointments
-- for Nishant, 2 transcripts, now-serving = 3):
--   SELECT d.full_name, b.token_number, b.slot_time, b.status, b.source
--     FROM bookings b JOIN doctors d ON d.id = b.doctor_id
--    WHERE b.booking_date = (now() AT TIME ZONE 'Asia/Kolkata')::date
--    ORDER BY d.full_name, b.token_number NULLS LAST, b.slot_time;
--
--   SELECT full_name, current_serving_token FROM doctors ORDER BY full_name;
-- ---------------------------------------------------------------------------
