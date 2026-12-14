import type { useTimers } from '@pkgs/clock-client-ts/solid';

export type CoachQuery = {
  readonly concept: string;
  readonly [fact: string]: string | number | boolean | null | undefined;
};

export type CoachPrompt = {
  readonly scope: string;
  readonly key: string;
  readonly query: CoachQuery;
  readonly idle?: CoachQuery | undefined;
};

type Request = { query: CoachQuery; due: number; expires: number };
type Timer = ReturnType<typeof useTimers>;
type Output = {
  readonly now: () => number;
  readonly timers: Timer;
  readonly available: () => boolean;
  readonly choose: (
    query: CoachQuery,
    now: number
  ) => {
    text: string | null;
    pending?: boolean;
  };
  readonly play: (text: string | null) => void;
  readonly busy: (busy: boolean) => void;
};

const BREATH_MS = 420;
const IDLE_MS = 18000;
const READY_RETRY_MS = 120;
const LOAD_TIMEOUT_MS = 3000;
const STALLED_PLAYER_MS = 15000;

function delay(query: CoachQuery) {
  if (query['reviewing']) return 550;
  switch (query.concept) {
    case 'moveReviewed':
    case 'puzzleReviewed':
      return 550;
    case 'gameEnded':
    case 'lessonCompleted':
    case 'puzzleSolved':
      return 160;
    default:
      return 280;
  }
}

function alarm(timers: Timer, fire: () => void) {
  let handle: unknown;
  const clear = () => timers.clearTimeout(handle);
  return {
    clear,
    after(ms: number) {
      clear();
      handle = timers.setTimeout(fire, ms);
    },
  };
}

export class CoachDirector {
  private prompt: CoachPrompt | undefined;
  private next: Request | undefined;
  private active = false;
  private restUntil = 0;
  private readonly wake;
  private idle: unknown;
  private readonly watchdog;

  constructor(private readonly out: Output) {
    this.wake = alarm(out.timers, this.deliver);
    this.watchdog = alarm(out.timers, this.finish);
  }

  show(prompt: CoachPrompt) {
    if (this.prompt?.scope !== prompt.scope) this.leave();
    if (this.prompt?.key === prompt.key) return;
    this.prompt = prompt;
    this.out.timers.clearTimeout(this.idle);
    this.request(prompt.query);
    const idle = prompt.idle;
    if (idle) {
      this.idle = this.out.timers.setTimeout(() => {
        if (this.prompt === prompt && !this.active && !this.next)
          this.request(idle);
      }, IDLE_MS);
    }
  }

  leave() {
    this.prompt = undefined;
    this.next = undefined;
    this.out.timers.clearTimeout(this.idle);
    this.wake.clear();
    this.finish();
    this.restUntil = 0;
    this.out.busy(false);
  }

  playing() {
    if (!this.active) return;
    this.watchdog.after(STALLED_PLAYER_MS);
  }

  readonly finish = () => {
    if (!this.active) return;
    this.watchdog.clear();
    this.active = false;
    this.out.play(null);
    this.restUntil = this.out.now() + BREATH_MS;
    this.schedule();
  };

  private request(query: CoachQuery) {
    if (query.concept === 'observing') {
      this.next = undefined;
      this.schedule();
      return;
    }
    const due = this.out.now() + delay(query);
    this.next = { query, due, expires: due + 4500 };
    this.schedule();
  }

  private schedule() {
    this.wake.clear();
    this.out.busy(this.active || !!this.next);
    if (this.active || !this.next) return;
    const at = Math.max(this.next.due, this.restUntil);
    this.wake.after(Math.max(0, at - this.out.now()));
  }

  private readonly deliver = () => {
    const request = this.next;
    if (!request || this.active) return;
    const now = this.out.now();
    this.next = undefined;
    if (now <= request.expires && this.out.available()) {
      const result = this.out.choose(request.query, now);
      if (result.pending) {
        this.next = { ...request, due: now + READY_RETRY_MS };
        this.schedule();
        return;
      }
      if (result.text) {
        this.active = true;
        this.watchdog.after(LOAD_TIMEOUT_MS);
        this.out.play(result.text);
        return;
      }
    }
    this.out.busy(false);
  };
}
