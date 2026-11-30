# database/

The clinic schema. **`init.sql` is the single source of truth** for tables, indexes,
constraints and the six seeded doctors. `apps/backend/app/db/models.py` mirrors it for
SQLite development — if you change one, change the other in the same PR.

| File | What it does | When to run |
| --- | --- | --- |
| `init.sql` | Schema + 6 seed doctors, idempotent | Once per database (Supabase project, or the compose `db` volume's first boot) |
| `seed_demo.sql` | Today's bookings, walk-in queue, 2 call transcripts | Any time before judging — safe to re-run every day |

---

## Supabase (production / judges' hosted demo)

1. <https://supabase.com> → **New project** → region closest to the demo audience.
   The live project (`ciwckyyhsdqunzeyldow`) is in **Tokyo (`ap-northeast-1`)**.
2. Save the database password in a password manager (never in chat or git).
3. **SQL Editor** → paste all of `init.sql` → **Run**.
4. Verify:
   ```sql
   select full_name, city, booking_mode, current_serving_token
     from doctors order by city, full_name;      -- expect 6 rows
   ```
5. Paste all of `seed_demo.sql` → **Run**. Verify:
   ```sql
   select d.full_name, b.token_number, b.slot_time, b.status, b.source
     from bookings b join doctors d on d.id = b.doctor_id
    where b.booking_date = (now() at time zone 'Asia/Kolkata')::date
    order by d.full_name, b.token_number nulls last, b.slot_time;
   ```
6. Project Settings → **Database** → *Connection string* → copy the host, then build:
   ```env
   DATABASE_URL=postgresql+asyncpg://postgres.<project-ref>:<password>@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres
   ```
   Port `6543` is the **transaction pooler** — it cannot use prepared statements, so the
   backend sets `statement_cache_size=0` automatically when it detects a pooler host
   (or when the port is 6543). Port `5432` (session mode) also works and is slightly faster.

   Use the **pooler** host, not `db.<project-ref>.supabase.co`: newer Supabase projects
   publish only an IPv6 address for the direct host, so anyone on an IPv4-only network
   (many ISPs, some Windows/mobile hotspots) gets `connection refused` / DNS failures.
   The pooler host is IPv4 and works everywhere. Copy the exact pooler host from the
   dashboard — the prefix is `aws-0-` for older projects and `aws-1-` for newer ones.

Re-running `init.sql` later does **not** alter existing tables (`CREATE TABLE IF NOT EXISTS`
is a no-op). For a schema change during the hackathon, either add `ALTER TABLE …` at the
bottom of the file, or reset the project (Supabase → Settings → General → *Reset database*)
and run both scripts again.

## Local Docker Postgres (judges' `docker compose up` path)

`docker-compose.yml` mounts this folder at `/docker-entrypoint-initdb.d`, so `init.sql`
runs automatically on the **first** boot of an empty volume. Seed data is deliberately
*not* mounted there — otherwise it would freeze at install date.

```bash
docker compose up -d db
docker compose exec -T db psql -U saathi -d saathi < database/seed_demo.sql
```

To start over completely: `docker compose down -v` (deletes the volume) and up again.

## Design notes worth knowing

- **Token uniqueness is enforced by the database**, not the app:
  `UNIQUE (doctor_id, booking_date, token_number)`. The API allocates under an advisory
  lock and retries on a unique violation, so two walk-ins at the same second get `#7` and
  `#8`, never `#7` twice.
- **`booking_date` defaults to IST date**, not UTC
  (`(now() AT TIME ZONE 'Asia/Kolkata')::date`) — otherwise a 1 am booking lands on
  yesterday for the doctor.
- **`slot_time`/`open_time`/`close_time` are IST wall-clock** (`TIME`), never timestamps.
  Timestamps (`called_at`, `checked_in_at`, …) are `TIMESTAMPTZ` in UTC; the API returns
  them with `+05:30`.
- **`ck_bookings_shape`** guarantees a booking is either token-shaped or slot-shaped, so
  the dashboard never has to guess.
- **RLS is enabled with no policies.** The API connects as the table owner and bypasses
  it; the Supabase REST API (anon key) is therefore closed until someone writes policies.
  If the browser ever talks to Supabase directly, add policies here — don't disable RLS.
- **Retention:** `call_transcripts.expires_at` carries the 30-day promise shown in the UI.
  A purge job (`DELETE … WHERE expires_at < now()`) belongs in the backend, not a cron in
  the database.
