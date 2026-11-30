# Phase 4 — simple setup for you

**Good news:** this Mac is enough for the first full test. I checked:
32 GB RAM, 12 CPU cores, 211 GB free disk, Docker installed and running.
We will test here first, then move the backend to the spare laptop for the public link.

I need **two accounts/keys** from you. Everything else I can do.

---

## 1. Supabase (database only)

We only need Supabase's **Postgres database**. Do **not** set up Supabase Auth,
Storage, Realtime, or extra services.

1. Open <https://supabase.com> and sign in (GitHub or email).
2. Click **New project**.
3. Name: `saathi`. Database password: make a strong password and save it in your
   password manager or Notes. Region: **Mumbai (ap-south-1)** if available.
4. Create the project and wait ~2 minutes.
5. Click **Connect** (top of the project) → **Connection string** → **URI**.
6. Copy the whole line that starts with `postgresql://`.
   If it shows `[YOUR-PASSWORD]`, replace that with the password you saved.
7. Paste it into the private file (step 3 below), after `DATABASE_URL=`.

Do **not** run any SQL by hand. I will run `database/init.sql` and
`database/seed_demo.sql` for you.

Free Supabase projects pause after inactivity. Before the demo, open the project
dashboard once so it is awake.

---

## 2. OpenRouter (real LLM)

1. Open <https://openrouter.ai> and sign in.
2. Add **$5–10** credit (Credits page). A paid model is needed for reliable tool calling.
3. Go to **Keys** → **Create key** → name it `saathi`.
4. Copy the key that starts with `sk-or-v1-`.
5. Paste it into the private file after `OPENROUTER_API_KEY=`.

The model is already set to `google/gemini-2.5-flash`. No need to change it.

---

## 3. The private file

I created this file for you:

```
/Users/dishu/Downloads/saathi/.env
```

It is hidden and ignored by git. Open it with TextEdit:

1. Open **Finder** → **Downloads** → **saathi**.
2. Press **Cmd + Shift + .** to show hidden files.
3. Right-click `.env` → **Open With** → **TextEdit**.
4. Fill only these two lines:

```
DATABASE_URL=paste-the-supabase-uri-here
OPENROUTER_API_KEY=paste-the-openrouter-key-here
```

5. Save and close.

Do **not** send these values in WhatsApp/chat. Just tell me "done".

---

## 4. What I will do after that

- Run the database schema and demo seed on Supabase.
- Download the Whisper and Kokoro models (no account needed).
- Start the backend and frontend on this Mac.
- Test the real Hindi/Hinglish voice, booking, doctor queue, QR and check-in.
- Only after it works here, set up the spare laptop + tunnel for a public link.
- Handle the GitHub merge with Vishi.

You do **not** need a domain, hosting, ngrok, or the spare laptop for this first test.

---

## 5. One blocker from Vishi

His backend branch `feat/backend-clinic-api` is a good start, but it currently has only:
database schema, patients, walk-in check-in and health.

Still missing:
doctors dashboard, bookings/queue-next, appointments, the real voice agent,
`/ws/voice`, and the Docker compose changes.

He needs to finish and push those before the full real voice flow can be tested.
