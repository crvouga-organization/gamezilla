import {
  useClock,
  useOptionalVisibilityPort,
  useTimers,
} from '@pkgs/clock-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import { booleanKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { defineContext } from '@pkgs/solid-context-client-ts/define-context';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  type ParentProps,
  untrack,
} from 'solid-js';

export type CoachQuery = {
  readonly concept: string;
  readonly [fact: string]: string | number | boolean | null | undefined;
};

/**
 * What the coach points at while a line plays: app controls carrying a
 * matching `data-coach-target`, and board cells carrying a matching
 * `data-coach-cell`. Both light up only while the coach is talking about them.
 */
export type CoachFocus = {
  readonly targets?: readonly string[] | undefined;
  readonly cells?: readonly string[] | undefined;
};

export type CoachPrompt = {
  readonly scope: string;
  readonly key: string;
  readonly query: CoachQuery;
  readonly focus?: CoachFocus | undefined;
  readonly idle?: CoachQuery | undefined;
  readonly idleFocus?: CoachFocus | undefined;
};

type Request = {
  query: CoachQuery;
  focus: CoachFocus | undefined;
  due: number;
  expires: number;
};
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
  readonly play: (text: string | null, focus?: CoachFocus) => void;
  readonly busy: (busy: boolean) => void;
};

const BREATH_MS = 420;
/** A long think is normal; only a player who seems to have drifted off is nudged. */
const IDLE_MS = 120_000;
const READY_RETRY_MS = 120;
const STALE_MS = 2500;
const KEPT_MS = 8000;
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
const LOAD_TIMEOUT_MS = 3000;
const FOCUS_LINGER_MS = 1200;
const STALLED_PLAYER_MS = 15000;

function delay(query: CoachQuery) {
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

class CoachDirector {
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
    this.request(prompt.query, prompt.focus);
    const idle = prompt.idle;
    if (idle) {
      this.idle = this.out.timers.setTimeout(() => {
        if (this.prompt === prompt && !this.active && !this.next)
          this.request(idle, prompt.idleFocus);
      }, IDLE_MS);
    }
  }

  leave() {
    this.prompt = undefined;
    this.next = undefined;
    this.out.timers.clearTimeout(this.idle);
    this.wake.clear();
    this.out.busy(this.active);
  }

  silence() {
    this.leave();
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

  private request(query: CoachQuery, focus: CoachFocus | undefined) {
    if (query.concept === 'observing') {
      this.next = undefined;
      this.schedule();
      return;
    }
    const due = this.out.now() + delay(query);
    const kept =
      KEPT.has(query.concept) || query['urgent'] === true ? KEPT_MS : STALE_MS;
    this.next = { query, focus, due, expires: due + kept };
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
        this.out.play(result.text, request.focus);
        return;
      }
    }
    this.out.busy(false);
  };
}

export type SpeakingAvatarSpeechArgs = {
  readonly text: string;
  readonly contextKey?: string | undefined;
  readonly enabled: boolean;
};

export type SpeakingAvatarSpeech = {
  readonly durationMs?: Accessor<number | null>;
  readonly isLoading: Accessor<boolean>;
  readonly isSpeaking: Accessor<boolean>;
};

export type SpeakingAvatarSpeaker = (
  args: Accessor<SpeakingAvatarSpeechArgs>
) => SpeakingAvatarSpeech;

function createPreference(onHydrated?: () => void) {
  return createKvState<boolean>({
    key: asKeyword('ui/speaking-avatar-muted'),
    default: false,
    codec: booleanKvCodec(asKeyword('ui/value')),
    ...(onHydrated ? { onHydrated } : {}),
  });
}

const CoachVoiceContext = defineContext<{
  preference: ReturnType<typeof createPreference>;
  speech: SpeakingAvatarSpeech;
  owner: Accessor<object | undefined>;
  busy: Accessor<boolean>;
  caption: Accessor<string>;
  focus: Accessor<CoachFocus | null>;
  show: (owner: object, prompt: CoachPrompt) => void;
  leave: (owner: object) => void;
}>('CoachVoice');

type CoachVoiceProps = ParentProps<{
  value: SpeakingAvatarSpeaker;
  createDialogue: () => (
    query: CoachQuery,
    now: number
  ) => { text: string | null; pending?: boolean };
}>;

const OFF = { text: '', enabled: false };

function selectorValue(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

/** Marks the controls and board cells a line is about, for as long as it is
 * in focus; `[data-coach-focus]` styles draw the ring (coach-focus.css). A
 * board that redraws its cells mid-line has them marked again. */
function spotlight(focus: CoachFocus) {
  if (typeof document === 'undefined') return () => undefined;
  const selectors = [
    ...(focus.targets ?? []).map(
      (name) => `[data-coach-target~="${selectorValue(name)}"]`
    ),
    ...(focus.cells ?? []).map(
      (cell) => `[data-coach-cell="${selectorValue(cell)}"]`
    ),
  ].join(',');
  if (!selectors) return () => undefined;
  const marked = new Set<Element>();
  const mark = () => {
    for (const element of document.querySelectorAll(selectors)) {
      if (marked.has(element)) continue;
      element.setAttribute('data-coach-focus', '');
      marked.add(element);
    }
  };
  mark();
  const watcher =
    typeof MutationObserver === 'undefined'
      ? undefined
      : new MutationObserver(mark);
  watcher?.observe(document.body, { childList: true, subtree: true });
  return () => {
    watcher?.disconnect();
    for (const element of marked) element.removeAttribute('data-coach-focus');
  };
}

function createPlayback(props: CoachVoiceProps) {
  const choose = untrack(() => props.createDialogue());
  const clock = useClock();
  const timers = useTimers();
  const visibility = useOptionalVisibilityPort();
  let ready = false;
  const [muted, setMuted] = createPreference(() => {
    ready = true;
  });
  const [line, setLine] = createSignal<SpeakingAvatarSpeechArgs>(OFF);
  const [focus, setFocus] = createSignal<CoachFocus | null>(null);
  const [busy, setBusy] = createSignal(false);
  let linger: unknown;
  const speech = untrack(() => props.value(line));
  let sequence = 0;
  const director = new CoachDirector({
    now: () => clock.now(),
    timers,
    available: () => !muted() && visibility?.isVisible() !== false,
    choose: (query, now) =>
      ready ? choose(query, now) : { text: null, pending: true },
    play: (text, about) => {
      timers.clearTimeout(linger);
      if (text) {
        setFocus(about ?? null);
        setLine({ text, enabled: true, contextKey: String(++sequence) });
        return;
      }
      setLine(OFF);
      linger = timers.setTimeout(() => setFocus(null), FOCUS_LINGER_MS);
    },
    busy: setBusy,
  });
  createEffect(
    () =>
      speech.isSpeaking()
        ? 'speaking'
        : speech.isLoading()
          ? 'loading'
          : 'idle',
    (state, before) => {
      if (state === 'speaking') director.playing();
      if (state === 'idle' && before) director.finish();
    }
  );
  createEffect(focus, (about) => (about ? spotlight(about) : undefined));
  onCleanup(() => timers.clearTimeout(linger));
  if (visibility)
    onCleanup(
      visibility.subscribe(() => {
        if (!visibility.isVisible()) director.silence();
      })
    );
  return {
    timers,
    visibility,
    muted,
    setMuted,
    speech,
    busy,
    line,
    focus,
    director,
  };
}

export function CoachVoiceProvider(props: CoachVoiceProps) {
  const {
    timers,
    visibility,
    muted,
    setMuted,
    speech,
    busy,
    line,
    focus,
    director,
  } = createPlayback(props);
  const [owner, setOwner] = createSignal<object>();
  let release: unknown;
  onCleanup(() => {
    timers.clearTimeout(release);
    director.silence();
  });
  const context: ReturnType<typeof CoachVoiceContext.use> = {
    preference: [
      muted,
      (value) => {
        setMuted(value);
        if (value) director.silence();
      },
    ],
    speech,
    busy,
    owner,
    caption: () => line().text,
    focus,
    show(source, prompt) {
      timers.clearTimeout(release);
      setOwner(source);
      if (!untrack(muted) && visibility?.isVisible() !== false)
        director.show(prompt);
    },
    leave(source) {
      if (untrack(owner) !== source) return;
      timers.clearTimeout(release);
      release = timers.setTimeout(() => {
        if (untrack(owner) !== source) return;
        setOwner(undefined);
        director.leave();
      }, 0);
    },
  };
  return (
    <CoachVoiceContext.Provider value={context}>
      {props.children}
    </CoachVoiceContext.Provider>
  );
}

export function useCoachVoice() {
  return CoachVoiceContext.useOptional();
}

export function useCoachMuted() {
  return useCoachVoice()?.preference ?? createPreference();
}

/** True while the coach is pointing at this control or cell. */
export function useCoachFocused(
  match: (focus: CoachFocus) => boolean
): Accessor<boolean> {
  const voice = useCoachVoice();
  return () => {
    const about = voice?.focus();
    return !!about && match(about);
  };
}

export function useCoachBusy() {
  return useCoachVoice()?.busy ?? (() => false);
}

export function useAvatarVoice(prompt: Accessor<CoachPrompt | undefined>) {
  const voice = useCoachVoice();
  const owner = {};
  if (voice) {
    const current = createMemo(prompt, {
      equals: (a, b) => a?.scope === b?.scope && a?.key === b?.key,
    });
    createEffect(current, (request) => {
      if (request) voice.show(owner, request);
      else voice.leave(owner);
    });
    onCleanup(() => voice.leave(owner));
  }
  const mine = () => voice?.owner() === owner;
  const isSpeaking = () => mine() && !!voice?.speech.isSpeaking();
  return {
    isSpeaking,
    isLoading: () => mine() && !!voice?.speech.isLoading(),
    caption: () => (isSpeaking() ? (voice?.caption() ?? null) : null),
    durationMs: () => (mine() ? (voice?.speech.durationMs?.() ?? null) : null),
  };
}
