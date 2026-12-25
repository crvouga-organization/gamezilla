import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { useTimers } from '@pkgs/clock-client-ts/solid';

export type CompanionQuery = {
  readonly concept: string;
  readonly [fact: string]: string | number | boolean | null | undefined;
};

export type CompanionFocus = {
  readonly targets?: readonly string[] | undefined;
  readonly cells?: readonly string[] | undefined;
};

export type CompanionPrompt = {
  readonly scope: string;
  readonly key: string;
  readonly query: CompanionQuery;
  readonly message?: string | undefined;
  readonly exactOnly?: boolean | undefined;
  readonly answers?: boolean | undefined;
  readonly focus?: CompanionFocus | undefined;
  readonly idle?: CompanionQuery | undefined;
  readonly idleFocus?: CompanionFocus | undefined;
};

export type Timer = ReturnType<typeof useTimers>;

export type DirectorOutput = {
  readonly now: () => number;
  readonly timers: Timer;
  readonly available: () => boolean;
  readonly choose: (
    query: CompanionQuery,
    now: number,
    preferredText?: string,
    exactOnly?: boolean
  ) => {
    text: string | null;
    pending?: boolean | undefined;
  };
  readonly play: (
    text: string | null,
    focus?: CompanionFocus,
    prompt?: Pick<CompanionPrompt, 'scope' | 'key'>
  ) => void;
  readonly busy: (busy: boolean) => void;
};

type Request = {
  scope: string;
  key: string;
  query: CompanionQuery;
  message: string | undefined;
  exactOnly: boolean | undefined;
  focus: CompanionFocus | undefined;
  due: number;
  expires: number;
};

const BREATH_MS = 420;
const IDLE_MS = 120_000;
const READY_RETRY_MS = 120;
const STALE_MS = 2500;
const KEPT_MS = 8000;
const LOAD_TIMEOUT_MS = 3000;
const STALLED_PLAYER_MS = 15000;

const KEPT: ReadonlySet<string> = new Set([
  'gameEnded',
  'puzzleSolved',
  'lessonCompleted',
  'hint',
  'puzzleHint',
  'lessonHint',
  'puzzleRevealed',
  'reviewBetter',
]);

export const SILENCED_SCOPES: ReadonlySet<string> = new Set([
  'puzzle',
  'puzzle-review',
  'pack',
  'lesson',
  'review',
]);

const INTERRUPT_ON_STEP_SCOPES: ReadonlySet<string> = new Set([
  'review',
  'puzzle-review',
]);

function delay(query: CompanionQuery) {
  switch (query.concept) {
    case 'replayStep':
      return 1250;
    case 'boardReviewed':
    case 'reviewStarted':
    case 'reviewEnded':
    case 'moveReviewed':
    case 'puzzleReviewed':
      return 550;
    case 'gameEnded':
    case 'lessonCompleted':
    case 'puzzleSolved':
      return 780;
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

export class CompanionDirector {
  private prompt: CompanionPrompt | undefined;
  private next: Request | undefined;
  private active = false;
  private restUntil = 0;
  private readonly wake;
  private idle: unknown;
  private readonly watchdog;

  constructor(private readonly out: DirectorOutput) {
    assert.defined(out.timers, 'CompanionDirector: timers must be defined');
    this.wake = alarm(out.timers, this.deliver);
    this.watchdog = alarm(out.timers, this.finish);
  }

  show(prompt: CompanionPrompt) {
    assert.nonEmptyString(
      prompt.scope,
      'CompanionDirector: prompt scope must be non-empty'
    );
    assert.nonEmptyString(
      prompt.key,
      'CompanionDirector: prompt key must be non-empty'
    );
    const sameScope = this.prompt?.scope === prompt.scope;
    if (!sameScope) this.leave();
    if (this.prompt?.key === prompt.key) return;
    if (
      this.active &&
      (prompt.answers === true ||
        (sameScope && INTERRUPT_ON_STEP_SCOPES.has(prompt.scope)))
    ) {
      this.finish();
      this.restUntil = 0;
    }
    this.prompt = prompt;
    this.out.timers.clearTimeout(this.idle);
    this.request(prompt, prompt.query, prompt.focus);
    const idle = prompt.idle;
    if (idle) {
      this.idle = this.out.timers.setTimeout(() => {
        if (this.prompt === prompt && !this.active && !this.next)
          this.request(prompt, idle, prompt.idleFocus);
      }, IDLE_MS);
    }
  }

  leave() {
    this.prompt = undefined;
    this.next = undefined;
    this.out.timers.clearTimeout(this.idle);
    this.wake.clear();
    this.out.busy(this.active);
    assert.equals(
      this.prompt,
      undefined,
      'CompanionDirector: prompt must be cleared on leave'
    );
  }

  silence() {
    this.leave();
    this.finish();
    this.restUntil = 0;
    this.out.busy(false);
    assert.ok(
      !this.active && this.prompt === undefined,
      'CompanionDirector: silenced director must be inactive'
    );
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

  private request(
    prompt: CompanionPrompt,
    query: CompanionQuery,
    focus: CompanionFocus | undefined
  ) {
    assert.nonEmptyString(
      query.concept,
      'CompanionDirector: query concept must be non-empty'
    );
    if (query.concept === 'observing') {
      this.next = undefined;
      this.schedule();
      return;
    }
    const due = this.out.now() + delay(query);
    const kept =
      KEPT.has(query.concept) || query['urgent'] === true ? KEPT_MS : STALE_MS;
    this.next = {
      scope: prompt.scope,
      key: prompt.key,
      query,
      message: prompt.message,
      exactOnly: prompt.exactOnly,
      focus,
      due,
      expires: due + kept,
    };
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
      const result = this.out.choose(
        request.query,
        now,
        request.message,
        request.exactOnly
      );
      if (result.pending) {
        this.next = { ...request, due: now + READY_RETRY_MS };
        this.schedule();
        return;
      }
      if (result.text) {
        this.active = true;
        this.watchdog.after(LOAD_TIMEOUT_MS);
        this.out.play(result.text, request.focus, {
          scope: request.scope,
          key: request.key,
        });
        return;
      }
    }
    this.out.busy(false);
  };
}
