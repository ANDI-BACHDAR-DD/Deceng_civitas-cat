import type { AnswerInput } from "./answers";

/**
 * Carries answers from the exam room to the server. The room shows a choice at once and hands it over here; this sends
 * one request at a time, keeps what could not be sent, and tries again. What is not yet on the server is also kept in the
 * browser's storage, so closing the tab during a connection problem loses nothing.
 */
export type Answer = { optionId: string | null; flagged: boolean; seconds: number };
export type Connection = "saved" | "saving" | "offline" | "signed-out";
type Reply = { status: number; remainingMs?: number };
type Options = {
  post: (action: "answer" | "submit", body: AnswerInput) => Promise<Reply>;
  storage: { read: () => string | null; write: (value: string | null) => void };
  onConnection: (connection: Connection) => void;
  /** The time that is really left, with every answer the server gives. */
  onTime: (remainingMs: number) => void;
  /** The server says the exam is over. */
  onClosed: () => void;
};

const SETTLE_MS = 300;
const RETRY_MS = [1000, 2000, 4000, 8000, 15_000];

export class AnswerQueue {
  private waiting = new Map<string, Answer>();
  private sending = new Map<string, Answer>();
  private request: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private ended = false;
  private tabSwitches = 0;

  constructor(private readonly options: Options) {}

  /** What an earlier visit could not send. It waits for start(), and is returned for the room to show. */
  restore(known: ReadonlySet<string>): Map<string, Answer> {
    try {
      for (const [id, a] of Object.entries(JSON.parse(this.options.storage.read() ?? "{}") as Record<string, Answer>)) {
        if (known.has(id)) this.waiting.set(id, { optionId: a.optionId ?? null, flagged: a.flagged === true, seconds: Number(a.seconds) || 0 });
      }
    } catch {
      this.options.storage.write(null);
    }
    return new Map(this.waiting);
  }

  /** The first request also brings the real time, because the page took a while to load. */
  start() {
    this.ended = false;
    this.schedule(0);
  }

  set(questionId: string, answer: Answer) {
    if (this.ended) return;
    this.waiting.set(questionId, answer);
    this.backUp();
    if (!this.failures) this.schedule(SETTLE_MS);
  }

  countTabSwitch(total: number) {
    this.tabSwitches = total;
  }

  /** Sends now, also when there is nothing to save: that is how the room learns the real time again. */
  flush(): Promise<void> {
    if (this.ended) return Promise.resolve();
    this.cancel();
    return (this.request ??= this.send().finally(() => {
      this.request = null;
      // Something changed while that request was on its way.
      if (this.waiting.size && !this.timer) this.schedule(SETTLE_MS);
    }));
  }

  /** Hands in the exam with everything that is still here. Resolves to false when the server could not be reached. */
  async submit(): Promise<boolean> {
    this.cancel();
    await this.request;
    this.cancel();
    const last = this.take();
    this.options.onConnection("saving");
    let reply = await this.post("submit", last);
    // Answers the server refuses must not keep an exam from being handed in.
    if (reply.status === 422) reply = await this.post("submit", { ...last, answers: [] });
    // 404: the exam is gone, so there is nothing left to send.
    if (reply.status === 200 || reply.status === 404) {
      this.ended = true;
      this.sending.clear();
      this.options.storage.write(null);
      return true;
    }
    this.putBack();
    this.options.onConnection(reply.status === 401 ? "signed-out" : "offline");
    this.schedule(RETRY_MS[0]!);
    return false;
  }

  /** For leaving the page. */
  stop() {
    this.ended = true;
    this.cancel();
  }

  private async send() {
    const batch = this.take();
    if (batch.answers.length) this.options.onConnection("saving");
    const reply = await this.post("answer", batch);
    if (this.ended) return;
    if (reply.status === 200) {
      this.sending.clear();
      this.failures = 0;
      this.backUp();
      this.options.onConnection("saved");
      if (reply.remainingMs !== undefined) this.options.onTime(reply.remainingMs);
      return;
    }
    if (reply.status === 409 || reply.status === 404) {
      this.putBack();
      this.options.onClosed();
      return;
    }
    if (reply.status === 422) {
      // The server will never accept this batch. Keeping it would block everything that comes after.
      this.sending.clear();
      this.backUp();
      return;
    }
    this.putBack();
    this.options.onConnection(reply.status === 401 ? "signed-out" : "offline");
    this.schedule(RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]!);
  }

  private async post(action: "answer" | "submit", body: AnswerInput): Promise<Reply> {
    try {
      return await this.options.post(action, body);
    } catch {
      return { status: 0 };
    }
  }

  private take(): AnswerInput {
    this.sending = this.waiting;
    this.waiting = new Map();
    return { answers: [...this.sending].map(([questionId, a]) => ({ questionId, ...a, seconds: Math.round(a.seconds) })), tabSwitches: this.tabSwitches };
  }

  /** What failed goes back, unless the person has changed that answer in the meantime. */
  private putBack() {
    this.waiting = new Map([...this.sending, ...this.waiting]);
    this.sending = new Map();
    this.backUp();
  }

  private backUp() {
    const all = new Map([...this.sending, ...this.waiting]);
    this.options.storage.write(all.size ? JSON.stringify(Object.fromEntries(all)) : null);
  }

  private schedule(ms: number) {
    if (this.ended) return;
    this.cancel();
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, ms);
  }

  private cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
