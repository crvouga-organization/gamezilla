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
import {
  CompanionDirector,
  type CompanionFocus,
  type CompanionPrompt,
  type CompanionQuery,
  SILENCED_SCOPES,
  type Timer,
} from './companion-director';

export type { CompanionPrompt, CompanionQuery };

export type SpeakingAvatarSpeechArgs = {
  readonly text: string;
  readonly contextKey?: string | undefined;
  readonly enabled: boolean;
};

export type SpeakingAvatarSpeech = {
  readonly durationMs?: Accessor<number | null>;
  readonly envelope?: Accessor<readonly number[] | null>;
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

type DeliveredLine = {
  readonly scope: string;
  readonly key: string;
  readonly text: string;
};

const CompanionVoiceContext = defineContext<{
  preference: ReturnType<typeof createPreference>;
  speech: SpeakingAvatarSpeech;
  owner: Accessor<object | undefined>;
  busy: Accessor<boolean>;
  caption: Accessor<string>;
  deliveredFor: (
    scope: string | undefined,
    key: string | undefined
  ) => string | null;
  focus: Accessor<CompanionFocus | null>;
  show: (owner: object, prompt: CompanionPrompt) => void;
  leave: (owner: object, unmounted?: boolean) => void;
}>('CompanionVoice');

type CompanionVoiceProps = ParentProps<{
  value: SpeakingAvatarSpeaker;
  createDialogue: () => (
    query: CompanionQuery,
    now: number,
    preferredText?: string,
    exactOnly?: boolean
  ) => { text: string | null; pending?: boolean | undefined };
}>;

const OFF = { text: '', enabled: false };
const FOCUS_LINGER_MS = 1200;

type MarkAttribute = 'data-companion-focus' | 'data-companion-hint';

function selectorValue(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function selectorsOf(focus: CompanionFocus): string {
  return [
    ...(focus.targets ?? []).map(
      (name) => `[data-companion-target~="${selectorValue(name)}"]`
    ),
    ...(focus.cells ?? []).map(
      (cell) => `[data-companion-cell="${selectorValue(cell)}"]`
    ),
  ].join(',');
}

export function markFocus(
  focus: CompanionFocus,
  attribute: MarkAttribute
): () => void {
  const selectors = selectorsOf(focus);
  if (typeof document === 'undefined' || !selectors) return () => undefined;
  let marked: ReadonlySet<Element> = new Set();
  const mark = () => {
    const wanted = new Set(document.querySelectorAll(selectors));
    for (const element of marked)
      if (!wanted.has(element)) element.removeAttribute(attribute);
    for (const element of wanted)
      if (!marked.has(element)) element.setAttribute(attribute, '');
    marked = wanted;
  };
  mark();
  const watcher =
    typeof MutationObserver === 'undefined'
      ? undefined
      : new MutationObserver(mark);
  watcher?.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-companion-cell', 'data-companion-target'],
  });
  return () => {
    watcher?.disconnect();
    for (const element of marked) element.removeAttribute(attribute);
  };
}

function createCompanionFocus(timers: Timer) {
  const [focus, setFocus] = createSignal<CompanionFocus | null>(null);
  let linger: unknown;
  createEffect(focus, (about) =>
    about ? markFocus(about, 'data-companion-focus') : undefined
  );
  onCleanup(() => timers.clearTimeout(linger));
  return {
    focus,
    hold: (about: CompanionFocus | undefined) => {
      timers.clearTimeout(linger);
      setFocus(about ?? null);
    },
    release: () => {
      timers.clearTimeout(linger);
      linger = timers.setTimeout(() => setFocus(null), FOCUS_LINGER_MS);
    },
  };
}

function silenceWhenHidden(
  visibility: ReturnType<typeof useOptionalVisibilityPort>,
  director: CompanionDirector
) {
  if (!visibility) return;
  onCleanup(
    visibility.subscribe(() => {
      if (!visibility.isVisible()) director.silence();
    })
  );
}

function trackSpeechDirector(
  speech: SpeakingAvatarSpeech,
  director: CompanionDirector
) {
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
}

function createPlayback(props: CompanionVoiceProps) {
  const choose = untrack(() => props.createDialogue());
  const clock = useClock();
  const timers = useTimers();
  const visibility = useOptionalVisibilityPort();
  let ready = false;
  const [muted, setMuted] = createPreference(() => {
    ready = true;
  });
  const [line, setLine] = createSignal<SpeakingAvatarSpeechArgs>(OFF);
  const [delivered, setDelivered] = createSignal<DeliveredLine | null>(null);
  const spot = createCompanionFocus(timers);
  const [busy, setBusy] = createSignal(false);
  const speech = untrack(() => props.value(line));
  let sequence = 0;
  const director = new CompanionDirector({
    now: () => clock.now(),
    timers,
    available: () => !muted() && visibility?.isVisible() !== false,
    choose: (query, now, preferredText, exactOnly) =>
      ready
        ? choose(query, now, preferredText, exactOnly)
        : { text: null, pending: true },
    play: (text, about, prompt) => {
      if (!text) {
        setLine(OFF);
        spot.release();
        return;
      }
      if (prompt) setDelivered({ ...prompt, text });
      spot.hold(about);
      setLine({ text, enabled: true, contextKey: String(++sequence) });
    },
    busy: setBusy,
  });
  trackSpeechDirector(speech, director);
  silenceWhenHidden(visibility, director);
  return {
    timers,
    visibility,
    muted,
    setMuted,
    speech,
    busy,
    line,
    delivered,
    setDelivered,
    focus: spot.focus,
    director,
  };
}

type VoiceState = {
  owner: Accessor<object | undefined>;
  setOwner: (owner: object | undefined) => void;
  getScope: () => string | undefined;
  setScope: (scope: string | undefined) => void;
  getRelease: () => unknown;
  setRelease: (handle: unknown) => void;
};

function makeShowHandler(
  playback: ReturnType<typeof createPlayback>,
  state: VoiceState
) {
  return (source: object, prompt: CompanionPrompt) => {
    const previousScope = state.getScope();
    playback.timers.clearTimeout(state.getRelease());
    state.setOwner(source);
    state.setScope(prompt.scope);
    const last = untrack(playback.delivered);
    if (
      last !== null &&
      (last.scope !== prompt.scope || last.key !== prompt.key)
    ) {
      playback.setDelivered(null);
    }
    if (
      previousScope !== undefined &&
      previousScope !== prompt.scope &&
      SILENCED_SCOPES.has(previousScope)
    ) {
      playback.director.silence();
    }
    if (!untrack(playback.muted) && playback.visibility?.isVisible() !== false)
      playback.director.show(prompt);
  };
}

function makeLeaveHandler(
  playback: ReturnType<typeof createPlayback>,
  state: VoiceState
) {
  return (source: object, unmounted = false) => {
    if (untrack(state.owner) !== source) return;
    playback.timers.clearTimeout(state.getRelease());
    const handle = playback.timers.setTimeout(() => {
      if (untrack(state.owner) !== source) return;
      state.setOwner(undefined);
      playback.setDelivered(null);
      const activeScope = state.getScope();
      if (
        unmounted &&
        activeScope !== undefined &&
        SILENCED_SCOPES.has(activeScope)
      )
        playback.director.silence();
      else playback.director.leave();
    }, 0);
    state.setRelease(handle);
  };
}

function createVoiceProviderContext(
  playback: ReturnType<typeof createPlayback>
): ReturnType<typeof CompanionVoiceContext.use> {
  const [owner, setOwner] = createSignal<object>();
  let release: unknown;
  let scope: string | undefined;
  onCleanup(() => {
    playback.timers.clearTimeout(release);
    playback.director.silence();
  });
  const state: VoiceState = {
    owner,
    setOwner,
    getScope: () => scope,
    setScope: (next) => {
      scope = next;
    },
    getRelease: () => release,
    setRelease: (next) => {
      release = next;
    },
  };
  return {
    preference: [
      playback.muted,
      (value) => {
        playback.setMuted(value);
        if (value) playback.director.silence();
      },
    ],
    speech: playback.speech,
    busy: playback.busy,
    owner,
    caption: () => playback.line().text,
    deliveredFor: (wantedScope, wantedKey) => {
      if (wantedScope === undefined || wantedKey === undefined) return null;
      const last = playback.delivered();
      return last?.scope === wantedScope && last.key === wantedKey
        ? last.text
        : null;
    },
    focus: playback.focus,
    show: makeShowHandler(playback, state),
    leave: makeLeaveHandler(playback, state),
  };
}

export function CompanionVoiceProvider(props: CompanionVoiceProps) {
  const playback = createPlayback(props);
  const context = createVoiceProviderContext(playback);
  return (
    <CompanionVoiceContext.Provider value={context}>
      {props.children}
    </CompanionVoiceContext.Provider>
  );
}

export function useCompanionVoice() {
  return CompanionVoiceContext.useOptional();
}

export function useCompanionMuted() {
  return useCompanionVoice()?.preference ?? createPreference();
}

export function useCompanionBusy() {
  return useCompanionVoice()?.busy ?? (() => false);
}

export function useAvatarVoice(prompt: Accessor<CompanionPrompt | undefined>) {
  const voice = useCompanionVoice();
  const owner = {};
  const current = createMemo(prompt, {
    equals: (a, b) => a?.scope === b?.scope && a?.key === b?.key,
  });
  if (voice) {
    createEffect(current, (request) => {
      if (request) voice.show(owner, request);
      else voice.leave(owner);
    });
    onCleanup(() => voice.leave(owner, true));
  }
  const mine = () => voice?.owner() === owner;
  const isSpeaking = () => mine() && !!voice?.speech.isSpeaking();
  return {
    isSpeaking,
    isLoading: () => mine() && !!voice?.speech.isLoading(),
    caption: () => (isSpeaking() ? (voice?.caption() ?? null) : null),
    settledText: () => {
      const active = current();
      return mine() && active
        ? (voice?.deliveredFor(active.scope, active.key) ?? null)
        : null;
    },
    durationMs: () => (mine() ? (voice?.speech.durationMs?.() ?? null) : null),
    envelope: () => (mine() ? (voice?.speech.envelope?.() ?? null) : null),
  };
}
