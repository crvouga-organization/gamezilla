import { assert } from '@platform/assert-shared/singleton';
import {
  useClock,
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { defineContext } from '@platform/solid-context-client/define-context';
import {
  type Accessor,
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
import {
  type CompanionSoundPreference,
  useOptionalCompanionSound,
} from './theme-context';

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

function useCompanionPreference(): CompanionSoundPreference {
  const provided = useOptionalCompanionSound();
  if (provided) return provided;
  const [muted, setMuted] = createSignal(false);
  return { muted, setMuted, silenced: muted, ready: () => true };
}

type DeliveredLine = {
  readonly scope: string;
  readonly key: string;
  readonly text: string;
};

const CompanionVoiceContext = defineContext<{
  preference: CompanionSoundPreference;
  speech: SpeakingAvatarSpeech;
  owner: Accessor<object | undefined>;
  busy: Accessor<boolean>;
  caption: Accessor<string>;
  deliveredFor: (
    scope: string | undefined,
    key: string | undefined
  ) => string | null;
  focus: Accessor<CompanionFocus | null>;
  show: (
    owner: object,
    prompt: CompanionPrompt,
    isVisible?: () => boolean
  ) => void;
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

function selectorValue(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function spotlight(focus: CompanionFocus) {
  if (typeof document === 'undefined') return () => undefined;
  const selectors = [
    ...(focus.targets ?? []).map(
      (name) => `[data-companion-target~="${selectorValue(name)}"]`
    ),
    ...(focus.cells ?? []).map(
      (cell) => `[data-companion-cell="${selectorValue(cell)}"]`
    ),
  ].join(',');
  if (!selectors) return () => undefined;
  const marked = new Set<Element>();
  const mark = () => {
    for (const element of document.querySelectorAll(selectors)) {
      if (marked.has(element)) continue;
      element.setAttribute('data-companion-focus', '');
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
    for (const element of marked)
      element.removeAttribute('data-companion-focus');
  };
}

function createCompanionFocus(timers: Timer) {
  const [focus, setFocus] = createSignal<CompanionFocus | null>(null);
  let linger: unknown;
  createSteadyEffect(focus, (about) => (about ? spotlight(about) : undefined));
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
  createSteadyEffect(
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

function createPlayback(
  props: CompanionVoiceProps,
  hasVisibleOwner: () => boolean
) {
  const choose = untrack(() => props.createDialogue());
  const clock = useClock();
  const timers = useTimers();
  const visibility = useOptionalVisibilityPort();
  const preference = useCompanionPreference();
  const [line, setLine] = createSignal<SpeakingAvatarSpeechArgs>(OFF);
  const [delivered, setDelivered] = createSignal<DeliveredLine | null>(null);
  const spot = createCompanionFocus(timers);
  const [busy, setBusy] = createSignal(false);
  const speech = untrack(() => props.value(line));
  let sequence = 0;
  const director = new CompanionDirector({
    now: () => clock.now(),
    timers,
    available: () =>
      !preference.silenced() &&
      visibility?.isVisible() !== false &&
      hasVisibleOwner(),
    choose: (query, now, preferredText, exactOnly) =>
      preference.ready()
        ? choose(query, now, preferredText, exactOnly)
        : { text: null, pending: true },
    play: (text, about, prompt) => {
      if (!text) {
        setLine(OFF);
        spot.release();
        return;
      }
      assert.ok(
        hasVisibleOwner(),
        'CompanionVoice: companion must be visible while speaking'
      );
      if (prompt) setDelivered({ ...prompt, text });
      spot.hold(about);
      setLine({ text, enabled: true, contextKey: String(++sequence) });
    },
    busy: setBusy,
  });
  trackSpeechDirector(speech, director);
  silenceWhenHidden(visibility, director);
  createSteadyEffect(preference.silenced, (silenced) => {
    if (silenced) director.silence();
  });
  return {
    timers,
    visibility,
    preference,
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
  setOwnerVisible: (visible: () => boolean) => void;
  getScope: () => string | undefined;
  setScope: (scope: string | undefined) => void;
  getRelease: () => unknown;
  setRelease: (handle: unknown) => void;
};

const NEVER_VISIBLE = () => false;
const ALWAYS_VISIBLE = () => true;

function makeShowHandler(
  playback: ReturnType<typeof createPlayback>,
  state: VoiceState,
  leave: (source: object, unmounted?: boolean) => void
) {
  return (
    source: object,
    prompt: CompanionPrompt,
    isVisible: () => boolean = ALWAYS_VISIBLE
  ) => {
    if (!isVisible()) {
      leave(source, true);
      return;
    }
    const previousScope = state.getScope();
    playback.timers.clearTimeout(state.getRelease());
    state.setOwner(source);
    state.setOwnerVisible(isVisible);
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
    if (
      !untrack(playback.preference.silenced) &&
      playback.visibility?.isVisible() !== false
    )
      playback.director.show(prompt);
  };
}

function makeLeaveHandler(
  playback: ReturnType<typeof createPlayback>,
  state: VoiceState
) {
  return (source: object, _unmounted = false) => {
    if (untrack(state.owner) !== source) return;
    playback.timers.clearTimeout(state.getRelease());
    const handle = playback.timers.setTimeout(() => {
      if (untrack(state.owner) !== source) return;
      state.setOwner(undefined);
      state.setOwnerVisible(NEVER_VISIBLE);
      playback.setDelivered(null);
      playback.director.silence();
    }, 0);
    state.setRelease(handle);
  };
}

function createVoiceProviderContext(
  props: CompanionVoiceProps
): ReturnType<typeof CompanionVoiceContext.use> {
  const [owner, setOwner] = createSignal<object>();
  let ownerVisible: () => boolean = NEVER_VISIBLE;
  let release: unknown;
  let scope: string | undefined;
  const hasVisibleOwner = () => untrack(owner) !== undefined && ownerVisible();
  const playback = createPlayback(props, hasVisibleOwner);
  onCleanup(() => {
    playback.timers.clearTimeout(release);
    playback.director.silence();
  });
  const state: VoiceState = {
    owner,
    setOwner,
    setOwnerVisible: (next) => {
      ownerVisible = next;
    },
    getScope: () => scope,
    setScope: (next) => {
      scope = next;
    },
    getRelease: () => release,
    setRelease: (next) => {
      release = next;
    },
  };
  const leave = makeLeaveHandler(playback, state);
  return {
    preference: playback.preference,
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
    show: makeShowHandler(playback, state, leave),
    leave,
  };
}

export function CompanionVoiceProvider(props: CompanionVoiceProps) {
  const context = createVoiceProviderContext(props);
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
  const { muted, setMuted, silenced } =
    useCompanionVoice()?.preference ?? useCompanionPreference();
  return [muted, setMuted, silenced] as const;
}

export function useCompanionBusy() {
  return useCompanionVoice()?.busy ?? (() => false);
}

export function useAvatarVoice(
  prompt: Accessor<CompanionPrompt | undefined>,
  visible?: Accessor<boolean>,
  isVisible?: () => boolean
) {
  const voice = useCompanionVoice();
  const owner = {};
  const current = createMemo(
    () => (visible && !visible() ? undefined : prompt()),
    {
      equals: (a, b) => a?.scope === b?.scope && a?.key === b?.key,
    }
  );
  if (voice) {
    createSteadyEffect(current, (request) => {
      if (request) voice.show(owner, request, isVisible);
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
