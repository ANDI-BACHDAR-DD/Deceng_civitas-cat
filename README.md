# CivitasCAT

A practice platform for SKD and SKB, the computer-based tests of Indonesia's civil service selection (CPNS). It scores a tryout with the rules of the 2026 selection and answers the question that applicants often forget to ask: passing the limit is one thing, but is this score high enough to be among the three times the quota that goes on to the next round?

The interface is in Indonesian, because its users are. Press "Buka demo tanpa daftar" to look around as a candidate who has finished three tryouts.

**Live:** https://civitas-cat.vercel.app

**Try this:** start "Mini Tryout SKD 1" and turn off your network halfway through. Keep answering, turn it on again, and hand in. Open the second full tryout to see the topic radar and the AI's diagnosis. Under "Jadi VIP", simulate the payment, then let the AI write five questions on your weakest topic. Then open "Simulasi SSCASN" and start with "Berkas bermasalah". Drag the duty stamp to where it belongs, then have the documents checked and see the four reasons this application would be rejected. Under "Formasi", type a higher TIU score and watch which formations come within reach.

**Status:** all four phases are done. Payments run in the Midtrans sandbox.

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
  app -->|"questions, topic totals, example documents"| gemini["Gemini"]
  midtrans["Midtrans"] -->|"signed notifications"| app
  browser -->|"own folder only"| storage[("Private bucket<br/>sscasn-docs")]
```

## Decisions worth explaining

**The database keeps the answer key, not the code.** Queries for a signed-in user run as the role `civitas_member`, which has no right to read `question_options.score_value` or `questions.explanation`. A query that asks for them by mistake fails instead of leaking. The key comes only from `attempt_review()`, for the owner of a finished exam, and closes again while they take the same package a second time.

**A rank is one number.** `total × 1,000,000 + TKP × 1,000 + TIU` sorts exactly the way the selection does: by total, then TKP, then TIU. TWK needs no digits, because it is what remains of the total. Ranks are counted with `ZCOUNT` of everyone above, so equal scores share a place. `ZREVRANK` would put them in the order of their ids.

**Redis may forget everything.** PostgreSQL holds the truth, and Redis a copy. When the copy is missing or old, it is written again in one `MULTI`. When Redis is away, PostgreSQL counts. A test asks both the same questions for all 14 formations and compares.

**Answers that can be computed are computed.** The tests work out the arithmetic, the number series and the comparisons again. They try all 120 orders of a queue, and check a syllogism against all 256 possible worlds. A deferred constraint trigger refuses any question whose key is not one 5 and four 0s (or 1 to 5 in TKP).

**The bank cannot be guessed.** While writing it, the best answer turned out to be the longest one in 82 of 110 questions. The distractors were rewritten, and a test now checks that always choosing the longest option fails the exam.

**One account for every demo visitor, but not one exam.** Whatever a visitor starts carries the id of their login session, and row-level security shows it to that session only. So two people can take the same tryout at the same time without seeing each other's answers. Their results get a rank but do not enter the ranking. The prepared history is put back every half hour without touching a running exam. The account cannot store documents.

## The exam room

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant R as Redis
  participant P as PostgreSQL
  B->>S: POST /api/exams/start
  S->>P: insert attempt, expires_at = now() + 100 minutes
  S->>R: SET civitas:exam:attempt:{id}:expires
  S-->>B: questions without scores or explanations
  loop Every change, one request at a time
    B->>B: show the choice, keep a copy in localStorage
    B->>S: POST /answer
    S->>R: certainly too late?
    S->>P: lock the attempt, check now() against expires_at, store
    S-->>B: time that is really left
  end
  B->>S: POST /submit with the last answers
  S->>P: lock, store, add up, close
  S->>R: ZADD national, ZADD formation
  S-->>B: score, passing grade, place among 3 x quota
```

**The server's clock is the only clock.** The browser shows a countdown, on a timer that does not change with the computer's clock, and every reply corrects it. PostgreSQL compares its own `now()` with `expires_at` in the transaction that stores the answer. Ten seconds of grace cover requests that were on their way. Answers sent with a late submission are dropped, and what was saved in time counts.

**Redis can only say no.** Its expiry key turns away requests that are certainly too late without a database query. If the key is missing or wrong, PostgreSQL decides, so losing Redis never ends an exam or extends one.

**A choice is never lost on the way.** `AnswerQueue` sends one request at a time, merges what changes meanwhile, tries again with growing pauses, and keeps unsent answers in the browser's storage. A reload picks them up. It has no React in it, so the tests can drop its connection.

**An exam ends once.** The button, the countdown and the server can all end it at the same moment. The attempt's row is locked while it is scored, so the second one finds it finished. Exams nobody came back to are closed by whoever opens a dashboard next, in small batches with `SKIP LOCKED`.

**Each exam has its own order.** Questions are sorted inside their subtest by a hash of the exam and the question. That needs no storage, and number 12 in the room is number 12 in the review.

**Two views.** The classic one behaves like the real test: a choice counts only after "Simpan dan lanjutkan", and unanswered questions are red. The other looks like an answer sheet, saves at once and works from the keyboard. Neither carries BKN's name as its own or its logo.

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

## Practising what went wrong

```mermaid
flowchart LR
  exam["Finished exams"] --> topics["analyse(): points and time per topic"]
  exam --> bank["Mistake bank<br/>civitas.mistakes()"]
  topics --> diagnosis["Diagnosis<br/>AI sees totals only"]
  topics --> write["AI writes 8 questions"]
  write --> code["Code drops duplicates,<br/>copies, lettered hints"]
  code --> solve["AI solves them<br/>without the key"]
  solve -->|"same answer, up to 5"| pack["REMEDIAL package"]
  solve -->|"another answer"| bin["Dropped"]
  pack --> exam
  bank --> retry["Retry with the key<br/>after each answer"]
```

**The AI has to pass its own test.** A model writes questions with their key. In a second request it solves them with shuffled options and no key, and also says whether each question is sound. A question stays only when both answers agree. Fewer than three left means no set at all. This does not make a wrong question impossible, so the review of a practice set says who wrote it.

**A practice set is an ordinary exam package.** It uses the same clock, scoring, review and answer key trigger as the rest, and holds nothing about the person who asked. So it is offered to the next member who needs that topic, which saves requests.

**The diagnosis gets totals, not people.** Gemini receives points and seconds per topic. Sentences with numbers of its own are removed, because the page already shows the right ones, and a topic that is not in the exam is dropped.

**A mistake is gone when it is right again.** The bank is not a table that can go stale. A query looks at the latest answer to every question, in an exam or in the bank. Its key closes while the same package is being taken.

## Payments

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant M as Midtrans
  participant P as PostgreSQL
  B->>S: POST /api/payments/vip
  S->>P: insert payment (PENDING), profile locked
  S->>M: Snap token for this order and price
  S-->>B: token, opens the popup
  M->>S: POST /api/webhooks/midtrans
  S->>S: SHA-512 over order, status, amount and secret
  S->>P: lock payment, record (transaction, status), change payment, recompute VIP
  B->>S: POST /api/payments/status, every 5 seconds
  S->>M: only if no notification has come: GET status
```

- **What the popup says proves nothing.** VIP comes from a signed notification, or from our own request to Midtrans when the notification is late.
- **Copies change nothing.** Midtrans repeats notifications. (transaction, status) is unique, and is stored in the same transaction as the change.
- **VIP is worked out from the payments**, so a refund ends it, unless another payment is still paid.
- **The demo button** sends two signed notifications through the same code. The VIP it gives belongs to that visit.

Free accounts get one full tryout and one registration with their own documents. The short tryout, the mistake bank and the example documents have no limit.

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
- **"Tampilan klasik"** instead of "Tampilan CAT BKN Klasik", so nobody takes it for BKN's own software.
- **Leaving the page is counted, not punished.** The count is shown in the result. The browser reports it, so it could not carry a penalty anyway.
- **Extra columns:** `session_key` for demo visitors, `is_ranked` and passing grades on packages, `score_skb` on attempts, `figure` on questions and options for figural questions, drawn as SVG from a list of shapes.
- **Documents of 2026:** identity card, transcript and one letter. The spec asked for a diploma, which is no longer uploaded.
- **Gemini 3.6 Flash** instead of 2.5, which Google no longer offers to new keys.
- **Seeding is part of the app.** The bank writes itself on the first visit after a deploy, so a corrected question needs no migration.
- **`payments.status` has three more values**, for payments that expire, are cancelled or refunded, and a separate table keeps the notifications.
- **VIP is paid once.** The spec has a yes or no for VIP and no end date, so there is no subscription.
- **Figure questions get no AI drill.** They need drawings, so the next weakest topic is offered.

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

They rebuild a throwaway database from the real migrations and run against real PostgreSQL and Redis: answer keys, scoring, rankings, row-level security, storage rules, the exam room with its time limit, lost connections, the document rules, the demo, the mistake bank, the AI drill and payments. No test calls Gemini or Midtrans.
