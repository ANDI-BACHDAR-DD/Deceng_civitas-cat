# CivitasCAT

A practice platform for SKD and SKB, the computer-based tests of Indonesia's civil service selection (CPNS). It scores a tryout with the rules of the 2026 selection and answers the question that applicants often forget to ask: passing the limit is one thing, but is this score high enough to be among the three times the quota that goes on to the next round?

The interface is in Indonesian, because its users are. Press "Buka demo tanpa daftar" to look around as a candidate who has finished three tryouts.

**Live:** https://civitas-cat.vercel.app

**Try this:** open "Simulasi SSCASN" and start with "Berkas bermasalah". Drag the duty stamp to where it belongs, then have the documents checked and see the four reasons this application would be rejected. Under "Formasi", type a higher TIU score and watch which formations come within reach.

**Status:** phase 2 of 4. There is a question bank, scoring, rankings, a formation explorer and the registration simulator. The exam room (phase 3) and AI drills with payments (phase 4) are next.

CivitasCAT is not connected to BKN, the Ministry of PANRB or SSCASN. Quotas, applicant numbers and competitors are simulated. All questions were written for this project.

## How the parts fit together

```mermaid
flowchart LR
  bank["Question bank<br/>src/lib/bank, 152 questions"] -->|"ensureBank(): when its hash changes"| pg[("PostgreSQL<br/>schema civitas")]
  browser["Browser"] --> app["Next.js server"]
  app -->|"asUser: SET LOCAL ROLE civitas_member<br/>row-level security, no answer key"| pg
  app -->|"asServer: scoring, bank, demo"| pg
  pg -->|"standings view, on a lost or old copy"| redis[("Upstash Redis<br/>sorted sets")]
  app -->|"rank = ZCOUNT(above) + 1"| redis
  browser -->|"own folder only"| storage[("Private bucket<br/>sscasn-docs")]
```

## Decisions worth explaining

**The database keeps the answer key, not the code.** Queries for a signed-in user run as the role `civitas_member`, which has no right to read `question_options.score_value` or `questions.explanation`. A query that asks for them by mistake fails instead of leaking. The key comes only from `attempt_review()`, for the owner of a finished exam, and closes again while they take the same package a second time.

**A rank is one number.** `total × 1,000,000 + TKP × 1,000 + TIU` sorts exactly the way the selection does: by total, then TKP, then TIU. TWK needs no digits, because it is what remains of the total. Ranks are counted with `ZCOUNT` of everyone above, so equal scores share a place. `ZREVRANK` would put them in the order of their ids.

**Redis may forget everything.** PostgreSQL holds the truth, and Redis a copy. When the copy is missing or old, it is written again in one `MULTI`. When Redis is away, PostgreSQL counts. A test asks both the same questions for all 14 formations and compares.

**Answers that can be computed are computed.** The tests work out the arithmetic, the number series and the comparisons again. They try all 120 orders of a queue, and check a syllogism against all 256 possible worlds. A deferred constraint trigger refuses any question whose key is not one 5 and four 0s (or 1 to 5 in TKP).

**The bank cannot be guessed.** While writing it, the best answer turned out to be the longest one in 82 of 110 questions. The distractors were rewritten, and a test now checks that always choosing the longest option fails the exam.

**One account for every demo visitor.** It is put back every half hour, its password cannot be changed, and it cannot store documents, because the next visitor would see them.

## The registration simulator

```mermaid
flowchart TD
  form["Formation, biodata"] --> sim["sscasn_simulations"]
  upload["Upload, checked by first bytes and size"] -->|"own folder, private bucket"| sim
  stamp["Stamp practice, geometry in millimetres"] --> sim
  sim --> who{"Whose documents?"}
  who -->|"examples"| ai["Gemini reads each document<br/>structured output, remembered per file"]
  who -->|"a real person's"| self["Checklist, ticked by the person<br/>(or Gemini, with a paid key and consent)"]
  ai --> judge["judge(): the same rules for everyone"]
  self --> judge
  judge --> verdict["MS or TMS, with what to fix"]
```

**The AI reads, the code decides.** Gemini reports what is on a document: the name, the addressee, whether a signature crosses the stamp. `judge()` compares that with the form and the formation. A sentence hidden in a letter can change what is read, but it cannot ask for a verdict, because there is no field for one.

**Real documents stay here.** Google may use and read what is sent to the free tier of the Gemini API, and asks not to send personal data there. So with a free key the AI only sees the example documents. The server enforces this whatever the browser sends, and a test proves it. Applicants check their own documents with a list that leads to the same rules.

**A verdict belongs to what was checked.** A trigger clears it as soon as the form or a document changes, and a verdict on documents that changed while they were being read is not stored.

**The rules are those of 2026.** For this selection, BKN merged the application letter with the statement and no longer asks for a diploma or a photo. It accepts paper and electronic stamps, and these follow opposite rules: a signature must run over the edge of a paper stamp, and must not touch an electronic one. The spec was written for the older rules.

## Scoring

| Subtest | Questions | Points per question | Limit | Maximum |
|---|---|---|---|---|
| TWK, national knowledge | 30 | 5 or 0 | 65 | 150 |
| TIU, reasoning | 35 | 5 or 0 | 80 | 175 |
| TKP, situational judgement | 45 | 1 to 5, 0 if empty | 166 | 225 |

General applicants, KepmenPANRB 674/2026. All three limits have to be met at once.

## Different from the spec

- **Next.js 16** instead of 15.
- **No service role key.** The spec lists `SUPABASE_SERVICE_ROLE_KEY`, which ignores row-level security. The server uses two limited database roles instead.
- **Extra columns:** `is_ranked` and passing grades on packages, `score_skb` on attempts, `figure` on questions and options for figural questions, drawn as SVG from a list of shapes.
- **Documents of 2026:** identity card, transcript and one letter. The spec asked for a diploma, which is no longer uploaded.
- **Gemini 3.6 Flash** instead of 2.5, which Google no longer offers to new keys.
- **Seeding is part of the app.** The bank writes itself on the first visit after a deploy, so a corrected question needs no migration.
- **A review page** was planned for phase 4. A simple one is already here, so the bank can be read.

## Run it locally

Needs Node.js 22, PostgreSQL 16 or newer and, for the tests, `redis-server`.

```bash
npm install
cp .env.example .env.local   # fill in the values, each is explained there
npm run dev
```

On a Supabase project, run the files in `supabase/migrations` in order. Then give the app's role a password and create the demo account:

```sql
alter role civitas_app password '<long random password>';
```

```bash
psql "$ADMIN_DATABASE_URL" -v demo_password_hash="'<bcrypt hash of DEMO_PASSWORD>'" -f supabase/demo.sql
```

`GET /api/health` says which parts are configured and how many questions the database holds.

## Tests

```bash
npm test
```

They rebuild a throwaway database from the real migrations and run against real PostgreSQL and Redis: answer keys, scoring, rankings, row-level security, storage rules, the document rules and the demo. No test calls Gemini.
