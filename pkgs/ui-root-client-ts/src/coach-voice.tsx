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
  CoachDirector,
  type CoachPrompt,
  type CoachQuery,
} from './coach-director';

export type { CoachPrompt, CoachQuery } from './coach-director';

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
  const [busy, setBusy] = createSignal(false);
  const speech = untrack(() => props.value(line));
  let sequence = 0;
  const director = new CoachDirector({
    now: () => clock.now(),
    timers,
    available: () => !muted() && visibility?.isVisible() !== false,
    choose: (query, now) =>
      ready ? choose(query, now) : { text: null, pending: true },
    play: (text) =>
      setLine(
        text ? { text, enabled: true, contextKey: String(++sequence) } : OFF
      ),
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
  if (visibility)
    onCleanup(
      visibility.subscribe(() => {
        if (!visibility.isVisible()) director.leave();
      })
    );
  return { timers, visibility, muted, setMuted, speech, busy, line, director };
}

export function CoachVoiceProvider(props: CoachVoiceProps) {
  const { timers, visibility, muted, setMuted, speech, busy, line, director } =
    createPlayback(props);
  const [owner, setOwner] = createSignal<object>();
  let release: unknown;
  onCleanup(() => {
    timers.clearTimeout(release);
    director.leave();
  });
  const context: ReturnType<typeof CoachVoiceContext.use> = {
    preference: [
      muted,
      (value) => {
        setMuted(value);
        director.leave();
      },
    ],
    speech,
    busy,
    owner,
    caption: () => line().text,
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
