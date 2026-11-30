# SAATHI PRD+TRD v3.0 — Engineering Review

**Reviewed:** 2026-11-30 · **Trajectory:** 6.0 (v1) → 8.1 (v2) → **8.9 (v3)**
**Verdict:** All three P0s from v2 are genuinely fixed, and the resolver now installs. The remaining defects are small and clustered in one place: **the safety filter's negation logic is clause-blind, which turns it into a new false-negative path.** Everything else is P2 polish you can safely defer.

---

## 1. Scorecard

| Area | Weight | v1 | v2 | v3 | Note |
|---|---|---|---|---|---|
| Requirements clarity & structure | 20% | 8.5 | 9.0 | **9.5** | Protocol, formulas, tests, cut list all map 1:1 |
| Data model correctness | 15% | 5.0 | 8.0 | **9.0** | `booked_at`/`checked_in_at` split, `attendee_name`, horizon — right shape |
| API + voice protocol | 15% | 6.0 | 8.0 | **9.0** | Chunked TTS with `seq`, `audio_end`, interrupt cancellation |
| Security & medical safety | 12% | 3.5 | 7.5 | **8.5** | Lockout + demo flag + consent; negation guard is clause-blind |
| Feasibility & reproducibility | 15% | 4.5 | 8.0 | **9.0** | Resolver clean, base image pinned, degraded boot |
| Design system | 10% | 9.0 | 9.0 | **9.0** | Contrast verified again; a11y motion/ARIA still absent |
| Product strategy | 8% | 3.0 | 6.5 | **7.0** | SLOs now real; still no market sizing |
| Execution plan & deliverables | 5% | 6.0 | 4.0 | **9.0** | T−45 freeze, per-stage cut list, 4 deliverables |
| **Weighted** | | **6.0** | **8.1** | **8.9** | |

---

## 2. Verification of the P0 fixes

### P0-1 — dependency conflict: **actually fixed**
I pulled the metadata for every pin. The set now resolves cleanly:

| Package | Constraint | Pinned | Verdict |
|---|---|---|---|
| `kokoro-onnx==0.4.5` | `numpy>=2.0.2`, `onnxruntime>=1.20.1`, `phonemizer-fork==3.3.1`, `espeakng-loader>=0.2.4` | — | — |
| `numpy` | `>=2.0.2` | `2.2.1` | satisfies |
| `onnxruntime` | `>=1.20.1` | `1.20.1` | exact floor |
| `phonemizer-fork` | `==3.3.1` (from kokoro) | `3.3.1` | exact match |
| `espeakng-loader` | `>=0.2.4` (from kokoro) | `0.2.4` | exact floor |
| `soundfile` | `numpy` (unpinned) | `0.13.1` | no conflict |
| `av` | (no `requires_dist`) | `14.0.1` | numpy-free wheel |
| `faster-whisper==1.1.0` | `onnxruntime<2,>=1.14` | `1.20.1` | satisfies |

All 10 new pins exist on PyPI, including `espeakng-loader==0.2.4` and `pytest-asyncio==0.25.0`. `python:3.11-slim` is the correct base (`onnxruntime==1.20.1` publishes cp311 manylinux **x86_64 and aarch64** wheels). This is the fix that mattered most and it's correct.

### P0-2 — latency SLO vs single WAV: **fixed credibly**
`audio_chunk` + `seq` + `audio_end` + interrupt cancellation + cached greeting is the right architecture. The 3.0s TTFA number is now physically reachable: STT (≤1.2s) → first sentence (≤0.8s) → one-sentence Kokoro synthesis (~0.6–1.2s CPU) ≈ 2.6–3.2s. Note the residual: **TTFA is met, total turn time is not** — a 3-sentence reply still takes ~6s of audio. Drop the "end-to-end < 3.5s" implication if it survives anywhere; TTFA is the honest metric.

### P0-3 — `checked_in_at` KPI corruption: **fixed**
`booked_at NOT NULL` + nullable `checked_in_at` + the 2–90 min `FILTER` guard is exactly right, and the note "never computed from `called_at − booked_at` across multi-day bookings" closes the loop. This also silently removes the old "avg wait" KPI, which is fine — "Estimated Wait = ahead × rolling_avg" is the defensible formula.

---

## 3. P1 — the one thing that can still hurt you

### P1-A. The negation guard is clause-blind, and it fails in both directions
The rule reads: "inspect the 35 characters immediately before and after the matched span; if any negation token appears, suppress." At 35 chars (~5–7 words) the window spans **clause boundaries**, so it cancels evidence that belongs to a different clause:

| Utterance | Correct action | Your filter's action | Why |
|---|---|---|---|
| `chest pain nahi hai lekin saans nahi aa rahi` | **108** | suppressed | `nahi` from clause 1 lands in the pre-window of the `saans nahi` match → **missed emergency** |
| `chest pain hai, ilaaj nahi hua` | **108** | suppressed | `nahi` from clause 2 lands in the post-window → **missed emergency on a true positive** |

Both are realistic Hindi/Hinglish utterances, and the second one is the dangerous class: a genuine cardiac complaint suppressed by an unrelated "nahi". A safety filter that fails closed has to be *conservative*, not symmetric.

**Fix:**
1. Split the transcript into clauses on `,` `;` `।` `.` `lekin` `par` `but` `aur` `and` `phir` before matching, and scope the negation window to the **same clause only**.
2. Give each red flag an inherent-negation policy. `saans nahi`, `behosh`, `unconscious`, `khoon bah` are **never** suppressible — they are already negative-state phrases; there is nothing for a negation word to flip.
3. On ambiguity (two clauses, one negated, one positive red flag) → **trigger**. Cost of a false 108 prompt is one wasted sentence; cost of a miss is the thing you built the filter for.
4. Add these three strings to `test_safety.py` as regression cases. They are the whole test.

### P1-B. 30-day retention is promised in user-facing copy with no mechanism
`call_transcripts.expires_at` is a **column that nothing reads**. The consent line at signup says *"auto-deleted after 30 days"*, so the product makes a DPDP claim the system cannot honor.

**Fix (30 lines):** on startup, schedule `DELETE FROM call_transcripts WHERE expires_at < NOW()` every 6h (asyncio task, no scheduler dep), and log the count. Also `DELETE FROM patients WHERE id = ... AND NOT EXISTS(active bookings)` is *not* what you want for erasure — see next item.

### P1-C. `DELETE /api/patients/me` destroys the clinic's records
`bookings.patient_id ... ON DELETE CASCADE` means patient erasure wipes the doctor's visit history *and* the queue rows that other tokens were numbered against. DPDP erasure and clinical record-keeping are different obligations; you currently satisfy one by violating the other.

**Fix:** soft-delete — `patients.anonymized_at TIMESTAMPTZ`, null out `full_name`/`phone`, delete `call_transcripts`, keep `bookings` with `attendee_name = 'Deleted patient'`. Cascades stay for transcripts (personal data), not for bookings (clinical record).

### P1-D. No STT concurrency control, and you just tightened the SLO to 3.0s
`faster-whisper` on CPU is serial. Two judges on two laptops (or a doctor plus a patient) → both Whisper runs contend for cores, and the p95 you published blows out by 2–3×. v2 flagged this; v3 raised the SLO instead of adding the guard.

**Fix:** `asyncio.Semaphore(1)` around STT (and `(2)` around TTS), queue with a visible "one moment" status frame, and return `429 CALL_IN_PROGRESS` with `Retry-After: 5` for the 3rd. Also set `pool_size=10, max_overflow=10` on the engine — 20 concurrent check-ins hold pooled connections while waiting on the advisory lock.

### P1-E. `PUBLIC_WS_URL=ws://localhost:8000` still breaks the shared link
You list "optional live URL via tunnel" as a deliverable. The moment a judge opens the deployed app from another machine, the browser resolves `ws://localhost:8000` to **their own machine** and the voice call fails silently — the highest-visibility failure possible in the demo.

**Fix:** `/api/config` derives it — `wsUrl = PUBLIC_WS_URL || (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + ':8000'` — and document that a tunnel must forward 8000 as well as 3000, or you proxy the WS through Next (reluctantly: Next route handlers don't upgrade WS, so use the explicit `BACKEND_WS_URL` env in the tunnel setup instead).

---

## 4. Spec-implementation mismatches (cheap, high-signal fixes)

1. **SLO says 20 concurrent check-ins; test #2 says 10.** Pick one number — a judge comparing the two finds the inconsistency in seconds.
2. **`ist_today()` takes no arguments, so acceptance test #4 has no mechanism.** You cannot mock `NOW()`. Change the signature to `ist_today(at TIMESTAMPTZ DEFAULT NOW())`, and have the Python side call `ist_today(:at)` so the test passes `2026-11-30T21:00:00Z` directly.
3. **Cancelled token numbers are reusable** (`MAX(...) WHERE status <> 'CANCELLED'`): a patient holding `#5` can see `#5` reissued. Compute `MAX` over all statuses.
4. **`doctor_days.current_booking_id` has no FK** → dangling pointer after a booking is deleted. Add `REFERENCES bookings(id) ON DELETE SET NULL`.
5. **`hashtext()` is an undocumented internal function.** Use `hashtextextended(text, 0)` (bigint) for the advisory lock.
6. **Sentence splitter will split on `Dr.`, `Rs. 500`, `10.30`.** Require the boundary to be followed by whitespace + an uppercase/Devanagari char, and skip single-letter/known abbreviations.
7. **WAV-per-chunk produces audible 50–200ms gaps between sentences** (each chunk carries its own RIFF header). For "human-like" cadence, emit raw PCM 16-bit mono 24kHz and schedule with `AudioContext` (gapless); keep WAV only if you accept the gaps.

---

## 5. The 11 P2s from v2: all still open (0/11)

Not fixed, not mentioned. None of them will fail a demo, but they are the difference between 8.9 and 9.3:

| # | Still open | Effort |
|---|---|---|
| 1 | `hashtext` → `hashtextextended` | 1 line |
| 2 | Cancelled token reuse | 1 line |
| 3 | `current_booking_id` FK | 1 line |
| 4 | `SAATHI-XXXX` collision → 500; retry loop | 5 lines |
| 5 | No pagination on `/patients?q=` / history | 10 lines |
| 6 | Tailwind v4 tokens have no home — needs `@theme` in `globals.css` | 10 lines |
| 7 | `wsUrl` derived from host | 3 lines |
| 8 | `POST /api/checkin` unthrottled (queue flooding, phone pre-binding) | 10 lines |
| 9 | Turn limit per *socket* → reconnect resets it; key on patient | 3 lines |
| 10 | `init: true`, `mem_limit`, no `web` healthcheck | compose only |
| 11 | `prefers-reduced-motion`, `aria-live` on transcript, orb as `<button>`, focus-visible | ~20 lines |

Also: `pytest`/`pytest-asyncio` sit in the runtime `requirements.txt` — move to `requirements-dev.txt` so the judge's image doesn't ship a test harness.

---

## 6. Honest verdict

**8.9/10.** v3 is a document I would hand to a contractor and expect working software back — protocol-level precision, verified pins, a real degraded-mode story, and an execution plan with a freeze and a cut list. The score is held below 9.5 by exactly one substantive thing (the clause-blind negation guard, P1-A) plus five small operational gaps, not by missing content.

**And that's the message: the document is no longer the bottleneck.** Three revisions fixed every P0 and every P1 that mattered; the remaining items are 20-minute edits. The risk has inverted — further doc polishing now costs demo hours, and the numbers in §1.4 stay unproven until something is measured. Build it, then replace §1.4's targets with your actual p95 from acceptance test #5, and cite that number in the deck. A measured 4.1s with a stated fallback beats a printed 3.0s that nobody timed.
