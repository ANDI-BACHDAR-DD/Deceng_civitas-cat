# CLAUDE.md — SYSTEM ROLE, ARCHITECTURE & PRD: CIVITASCAT

## 1. System Role & Engineering Standards
You are a Principal Fullstack Software Engineer and EdTech Systems Architect building **"CivitasCAT"**, a High-Concurrency Computer-Based Testing (CAT) Platform & AI-Powered SSCASN CPNS Registration Simulator.

This project combines **commercial SaaS readiness** with **Middle-to-Senior Fullstack Engineering** architecture: server-authoritative exam timers via Upstash Redis, real-time national & 3x-quota formation leaderboards using Redis Sorted Sets (`ZADD`/`ZREVRANK`), Multimodal AI administrative document verification (MS/TMS audit), adaptive AI remedial question generation, and Midtrans QRIS monetization.

## 2. Tech Stack & Ecosystem (GitHub + Supabase + Vercel + Upstash + Gemini + Midtrans)
- **Framework:** Next.js 15+ (App Router), TypeScript (Strict Mode, zero `any`), React Server Components & Server Actions.
- **Styling & UI:** Tailwind CSS, Shadcn UI, Lucide Icons, Recharts (for TWK/TIU/TKP weakness radar charts & score distribution), TanStack Query.
- **Database, Storage & Auth:** Supabase (PostgreSQL, Supabase Auth with Email/Google OAuth, Supabase Storage private bucket `sscasn-docs` for administrative document uploads, Row-Level Security / RLS).
- **ORM / DB Client:** Drizzle ORM + `postgres` driver + Supabase JS Client.
- **Server-Authoritative Exam State & Leaderboard:** Upstash Redis (`@upstash/redis`) for authoritative exam countdown TTL (`exam:attempt:{id}:expires`), optimistic answer buffering, and real-time `ZSET` rankings (`leaderboard:national`, `leaderboard:formation:{id}`).
- **AI Document Auditor & Adaptive Drill Generator:** Vercel AI SDK (`ai` + `@ai-sdk/google`) using `gemini-2.5-flash` (Multimodal PDF/Image inspection for SSCASN MS/TMS verification + `generateObject` with Zod for adaptive HOTS question generation).
- **Payment Gateway:** Midtrans Snap (Sandbox QRIS/VA) with SHA-512 verification + idempotent webhook + 1-Click Demo Upgrade Simulator.
- **Testing & CI:** Vitest (unit tests for BKN SKD scoring rules — TWK/TIU binary vs TKP 1-5 scale, passing grade validation, and Redis leaderboard ranking), GitHub Actions CI.

## 3. Strict Coding & Anti-Error Rules
1. **Zero Placeholders:** Never write `// TODO` or partial snippets. Deliver complete, compilable, strict TypeScript files.
2. **Next.js 15 & Build Safety:** Always await `params` and `searchParams` in App Router routes. Ensure `npm run build` and `tsc --noEmit` succeed with zero errors at the end of every phase.
3. **Exact BKN Scoring & Exam Integrity:**
   - Enforce exact passing grade validation: `passed = (score_twk >= 65) && (score_tiu >= 80) && (score_tkp >= 166)`.
   - Never trust client-side clocks for exam submission. Validate `NOW() <= attempt.expires_at + interval '10 seconds'` on the server; auto-submit expired attempts automatically.
   - Store all IDR subscription amounts in `bigint` or `integer`.
4. **Phased Execution:** Execute strictly one phase at a time. Stop and wait for my confirmation after completing each phase.

## 4. Tool & CLI Execution Rules (GitHub, Supabase, Vercel)
1. **GitHub:** Initialize Git, create public repository `civitas-cat` (via `gh repo create` or GitHub MCP), and commit logically per phase (e.g., `feat(phase-1): scaffold nextjs, exam schema, auth, and cpns seeder`).
2. **Supabase:** Execute SQL migrations, RLS policies, and create private storage bucket `sscasn-docs` in my connected Supabase project.
3. **Vercel:** Link repository to Vercel, provide the exact checklist of required `.env` variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `GEMINI_API_KEY`, `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`), and verify clean production build.
4. **Documentation:** Create a comprehensive `README.md` with a Mermaid architecture diagram of the Server-Authoritative CAT Engine & AI Document Verifier, local setup instructions, and live demo instructions.

---

# PRODUCT REQUIREMENTS DOCUMENT (PRD): CIVITASCAT

## 1. Executive Summary
CivitasCAT prepares CPNS applicants end-to-end: from simulating SSCASN administrative document screening with AI (preventing TMS disqualifications) to taking realistic CAT SKD/SKB exams backed by Redis server-authoritative timers, real-time 3x-quota formation leaderboards, mistake banks, and AI weakness diagnostics.

## 2. User Personas & Access Control
1. **CPNS Candidate (Authenticated):** Configures education profile, runs SSCASN administrative document simulations, takes SKD/SKB CAT exams, reviews mistake banks & AI diagnostics, and upgrades to VIP via Midtrans.
2. **Portfolio Recruiter / Demo Guest:** Uses **"1-Click Demo Login"** on the landing/login page to immediately enter a pre-seeded candidate profile (**"Andi Pratama — S-1 Teknologi Informasi"** targeting *Pranata Komputer Ahli Pertama*) with completed exam history, AI diagnostic radar, mistake bank items, and an active Tryout package ready to launch.

## 3. Core Functional Requirements

### Module A: Auth, Education Profile & Formation Recommender
- **F-01 (Auth & 1-Click Demo Login):** Supabase Auth (Email/Password + Google OAuth) + **1-Click Demo Login** (`demo@civitascat.id`).
- **F-02 (Formation Explorer & Opportunity Calculator):** Filterable directory of simulated CPNS formations showing `quota_count`, `historical_applicants`, competition ratio (`1 : X`), and eligibility matching based on the user's `education_level` and `major_name`.

### Module B: SSCASN Registration Simulator & AI Document Auditor
- **F-03 (Step-by-Step SSCASN Wizard `/dashboard/sscasn`):**
  1. Select Agency & Formation (`Pranata Komputer Ahli Pertama`, `Analis Kebijakan`, `Auditor`, etc.).
  2. Fill Biodata & Upload Documents (KTP, Ijazah, Transkrip Nilai, Surat Lamaran) to Supabase Storage (`sscasn-docs`) + interactive **e-Meterai Placement Preview** toggle.
- **F-04 (Multimodal AI Document Verification `/api/ai/verify-documents`):**
  - Sends uploaded document metadata/content to Gemini 2.5 Flash with Structured Output (`GenerateObject`) checking: degree-to-formation alignment, document completeness, e-Meterai & signature presence, and formatting rules.
  - Returns official simulation status: **`MS` (Memenuhi Syarat)** or **`TMS` (Tidak Memenuhi Syarat)** with itemized remediation checklist.

### Module C: Server-Authoritative CAT Exam Engine
- **F-05 (Exam Session Initialization `/api/exams/start`):**
  - Creates an `exam_attempts` record (`IN_PROGRESS`), sets `expires_at = NOW() + duration_minutes`, stores authoritative expiry key in Upstash Redis, and returns shuffled/ordered questions without exposing `score_value` or `explanation` to the client payload!
- **F-06 (Dual-Theme CAT Interface `/exam/[attemptId]`):**
  - Toggle between **"Tampilan CAT BKN Klasik"** (authentic BKN exam layout & question grid colors) and **"Mode Modern Fokus"**.
  - Interactive question navigation grid (Answered Green, Unanswered Red, Flagged Yellow), optimistic auto-save (`POST /api/exams/[attemptId]/answer`), tab-switch anti-cheat counter, and server-enforced auto-submit when timer hits `00:00:00`.
- **F-07 (Precision BKN Scoring & Redis Sorted Set Ranking `/api/exams/[attemptId]/submit`):**
  - Computes `score_twk`, `score_tiu`, `score_tkp` (1–5 weighted options), evaluates passing grade (`65 / 80 / 166`), pushes total score into Upstash Redis Sorted Sets (`ZADD`), and calculates National Rank + **Top 3x Formation Quota Eligibility**.

### Module D: AI Diagnostics, Mistake Bank & Remedial Drill
- **F-08 (Post-Exam Analytics & Radar Chart `/dashboard/results/[attemptId]`):**
  - Recharts Radar & Bar charts breaking down accuracy and average seconds-per-question across sub-topics (`Silogisme`, `Pilar Negara`, `Pelayanan Publik`, `SDLC`, etc.).
  - **AI Diagnostic & Remedial Generator:** Button **"Generate 5 AI Remedial Questions"** targeting the user's lowest-scoring sub-topic using Gemini 2.5 Flash Structured Output.
- **F-09 (Automated Mistake Bank `/dashboard/mistakes`):** Automatically aggregates all questions where the user scored `0` (TWK/TIU) or `< 4` (TKP) with full explanations and "Retry Mistake" mode.

### Module E: VIP Monetization (Midtrans QRIS / VA)
- **F-10 (Freemium Gate & Midtrans Checkout):** Free users get 1 full SKD Tryout + 1 SSCASN Simulation; unlocking unlimited packages & AI Remedial Drills uses Midtrans Snap (plus a **1-Click Demo VIP Upgrade Simulator** for portfolio reviewers).

## 4. Database Schema (PostgreSQL / Supabase)
1. `profiles`: `id` (uuid, FK auth.users), `email` (text), `full_name` (text), `education_level` (text), `major_name` (text), `target_province` (text), `is_pro` (boolean, default false), `created_at` (timestamptz)
2. `formations`: `id` (uuid), `agency_name` (text), `position_title` (text), `placement_region` (text), `required_majors` (jsonb), `quota_count` (int), `historical_applicants` (int), `passing_grade_twk` (int, default 65), `passing_grade_tiu` (int, default 80), `passing_grade_tkp` (int, default 166)
3. `sscasn_simulations`: `id` (uuid), `user_id` (uuid, FK), `formation_id` (uuid, FK), `documents` (jsonb), `verdict` (`MS` | `TMS`), `audit_notes` (jsonb), `created_at` (timestamptz)
4. `exam_packages`: `id` (uuid), `title` (text), `category` (`SKD` | `SKB` | `REMEDIAL`), `duration_minutes` (int), `total_questions` (int), `is_free` (boolean), `created_at` (timestamptz)
5. `questions`: `id` (uuid), `package_id` (uuid, FK), `subtest` (`TWK` | `TIU` | `TKP` | `SKB`), `topic_tag` (text), `difficulty` (`EASY` | `MEDIUM` | `HOTS`), `question_text` (text), `explanation` (text), `order_number` (int)
6. `question_options`: `id` (uuid), `question_id` (uuid, FK), `option_label` (text), `option_text` (text), `score_value` (int)

7. `exam_attempts`: `id` (uuid), `user_id` (uuid, FK), `package_id` (uuid, FK), `formation_id` (uuid, nullable FK), `status` (`IN_PROGRESS` | `SUBMITTED` | `EXPIRED`), `started_at` (timestamptz), `expires_at` (timestamptz), `submitted_at` (timestamptz, nullable), `score_twk` (int), `score_tiu` (int), `score_tkp` (int), `total_score` (int), `is_passed_pg` (boolean), `tab_switch_count` (int), `ai_diagnostic` (jsonb, nullable)
8. `attempt_answers`: `id` (uuid), `attempt_id` (uuid, FK), `question_id` (uuid, FK), `selected_option_id` (uuid, nullable FK), `is_flagged` (boolean), `time_spent_seconds` (int), `answered_at` (timestamptz), unique(`attempt_id`, `question_id`)
9. `payments`: `id` (uuid), `user_id` (uuid, FK), `midtrans_order_id` (text, unique), `amount_idr` (bigint), `status` (`PENDING` | `SETTLEMENT`), `created_at` (timestamptz)

## 5. Phased Execution Roadmap

- **Phase 1 (Foundation, Exam Schema, Auth & CPNS Bank Seeder):** Scaffold Next.js 15 + TypeScript + Tailwind + Shadcn UI, execute Supabase SQL migrations + RLS policies + `sscasn-docs` bucket, implement Auth + 1-Click Demo Login, and create a rich Database Seeder (realistic TWK, TIU, TKP & SKB Pranata Komputer questions, formations, and pre-seeded Redis leaderboard scores).
- **Phase 2 (SSCASN Registration Simulator & Multimodal AI Document Verifier):** Build the Formation Explorer & Opportunity Calculator, step-by-step SSCASN Registration Wizard with file upload & interactive e-Meterai placement preview, and `/api/ai/verify-documents` using Gemini 2.5 Flash Structured Output (`MS` vs `TMS` audit).
- **Phase 3 (Server-Authoritative CAT Exam Engine & Redis Leaderboard):** Build `/api/exams/start`, `/exam/[attemptId]` with Classic CAT BKN vs Modern theme toggle, server-enforced Redis timer, optimistic answer auto-save, `/api/exams/[attemptId]/submit` with BKN passing-grade calculation & Redis Sorted Set (`ZSET`) 3x-quota ranking, and Vitest unit tests for scoring & ranking logic.
- **Phase 4 (AI Diagnostics, Mistake Bank, Midtrans VIP & Production Deploy):** Build Post-Exam Radar Analytics, AI Remedial Drill Generator, Mistake Bank (`/dashboard/mistakes`), Midtrans Snap VIP upgrade + 1-Click Demo Simulator, GitHub Actions CI, `README.md` with Mermaid architecture diagram, and verify clean Vercel deployment.

## 6. Decisions taken during the build (see README, "Different from the spec")
- UI text is Indonesian and informal ("kamu"), because CPNS applicants read it. Code, comments, commits and docs are in English.
- Next.js 16, the current stable version, instead of 15.
- No `SUPABASE_SERVICE_ROLE_KEY`: the server connects as `civitas_app` and switches to `civitas_member` for signed-in users (`asUser`), so row-level security applies to every query. `asServer` is only for the bank, scoring, rankings, the demo and sign-in.
- CivitasCAT lives only in the schemas `civitas` and `civitas_private` and the bucket `sscasn-docs`. It shares a Supabase project with other apps: never touch their schemas. Redis is shared too: every key starts with `civitas:`.
- The answer key (`question_options.score_value`, `questions.explanation`) is not readable by `civitas_member`. A candidate sees it only through `attempt_review()`, after submitting. Never grant these columns, never send them to the browser before the exam ends.
- The question bank is code: `src/lib/bank`. `ensureBank()` writes it to the database when its hash changes. Write drafts with the right answer first (TKP: 5 points down to 1); `build()` places them. Do not reorder or remove questions of a published package: their ids come from their position, and finished exams point at them. Append, or make a new package.
- Every question is written for this project. Never add leaked or copied exam questions. Computable answers must be computed in `test/bank.test.ts`.
- Formations, quotas and competitors are invented. Every page that shows them says so. Never present them as BKN data.
- `rankKey()` in `src/lib/exam/leaderboard.ts` is the only definition of the order (total, TKP, TIU). Read ranks with `standingOf()`, never with `ZREVRANK`, which breaks ties by name.
- PostgreSQL is the truth for rankings (`civitas_private.standings`), Redis is a copy that may be lost at any time.
- The passing grade is KepmenPANRB 674/2026 for general applicants. The short tryout has a fifth of it, rounded up.
- The shared demo account cannot upload documents: the next visitor would see them.
- Exam history for the demo comes from `src/lib/demo/data.ts` and is scored by `scoreExam()`, the same function real exams use.
- Registration simulator (phase 2): `src/lib/sscasn`. `documents.ts` has the 2026 upload rules, `judge.ts` is the only place that decides MS or TMS, `reading.ts` is what the AI may report, `placement.ts` the stamp geometry in millimetres. The AI never gets a field for a verdict.
- A real applicant's documents may go to Gemini only when `GEMINI_PAID` is "true" and the person agreed. `aiMayRead()` guards this on the server. Never weaken it, never log a reading, never store one of a real person: only `sample_readings`, for the files in `public/contoh`.
- After changing the prompt or schema in `read.ts` or `reading.ts`, raise `READING_VERSION`. After changing a sample file (`scripts/make-samples.py`), update `SAMPLE_SIZES`.
- Members write formation, biodata and placement. Documents and verdicts are written by the server only. The trigger `reset_verdict` clears a verdict when any input changes.
- Never ask for a NIK or a family card number.
- Client components import types from `src/lib/sscasn/schemas.ts` and `src/lib/labels.ts`, never values from `src/lib/db`.
- Exam room (phase 3): `src/lib/exam/engine.ts` is the only place that starts, saves, scores and closes exams. Time is PostgreSQL's `now()` against `expires_at`, plus `GRACE_SECONDS`. The Redis expiry key may only refuse early, never allow.
- `submitExam()` and `closeExpired()` both end in `score()` with the attempt's row locked, and write to Redis only after the commit. Keep that order.
- `loadRoom()` reads as `civitas_member`, which cannot see the key. Never build the room with `asServer`.
- Demo visitors: `asUser` and the engine take an `Actor` with the login session. Rows with a `session_key` belong to one visitor, are hidden from others by RLS, and never enter `standings` or Redis. Server-side queries must compare it with `is not distinct from`.
- Question order comes from `civitas.question_place(attempt, question)`. The room and `attempt_review()` must sort alike.
- `src/lib/exam/answer-queue.ts` has no React and no browser globals, so `test/room.test.ts` can drive it. The room component only draws and forwards.
- The classic view keeps a choice as a draft until it is saved. That is on purpose, as in the real CAT. Say so wherever it can surprise.
- VIP (phase 4): `civitas_private.is_vip(user, session)` is the only definition. Pages use `vip` from `requireMember()`, never `profile.isPro`. `is_pro` is recomputed from the payments by `refreshVip()`, never set by hand in code. A demo visitor's VIP is a payment with their `session_key`.
- Payments: every status report, from the webhook, from `checkPayment()` or from the simulator, goes through `apply()` in `src/lib/payments.ts`. The amount and the order come from our row, never from the browser. The Midtrans account is shared, so `X-Override-Notification` must stay.
- AI calls go through `askAi()` in `src/lib/ai.ts`. Never send a name, an email or an id. `factsOf()` is all the diagnosis may see.
- Practice sets: `writeDrill()` must keep the second, keyless request. Never store a question the solver disagreed with. They are packages of the category REMEDIAL and need `drill`. `ensureBank()` does not touch them.
- The mistake bank is the function `civitas.mistakes()`. A change to what counts as a mistake (0 points, or below 4 in TKP) belongs there and in `retryMistake()`.
- Free limits: one ranked tryout in `startExam()`, one simulation with own documents in `startSimulation()` (`free_check_used_at`). The texts are in `src/lib/vip.ts`.
