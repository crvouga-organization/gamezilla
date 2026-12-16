import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { duration } from '@pkgs/ui-root-shared-ts/motion';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  omit,
  Show,
  untrack,
} from 'solid-js';
import robotImage from '../../assets/fluent-emoji/robot.webp?inline';
import {
  type CompanionPrompt,
  type SpeakingAvatarSpeaker,
  type SpeakingAvatarSpeech,
  useAvatarVoice,
  useCompanionMuted,
  useCompanionVoice,
} from '../companion-voice';
import { iconPixels } from '../create-icon/index';
import { AutomationArt } from '../illustration/index';
import { ResponsiveSurface } from '../responsive-surface/index';
import { useScreenActive } from '../screen-focus/index';
import type { SoundIndicatorState } from '../sound-indicator/index';
import { SoundIndicator } from '../sound-indicator/index';
import { SpeechBubble } from '../speech-bubble/index';
import { Switch } from '../switch/index';
import { P } from '../text/index';
import { useOptionalReducedMotion } from '../theme-context/index';

export { useCompanionMuted } from '../companion-voice';

import styles from './companion-face.module.css';

export type CompanionMood =
  | 'calm'
  | 'pleased'
  | 'delighted'
  | 'kind'
  | 'curious'
  | 'thinking'
  | 'surprised'
  | 'concerned'
  | 'alarmed';

const SETTLED = { transform: 'none', easing: 'ease-in-out' };
const REACTIONS = {
  calm: ['translateY(5%) scaleY(.94)', 'translateY(-2%)'],
  kind: ['rotate(-6deg) translateY(3%)', 'rotate(2deg)'],
  curious: ['translate(3%, -4%) rotate(8deg)', 'rotate(6deg)'],
  thinking: ['rotate(-6deg) translateY(-2%)', 'rotate(-4deg)'],
  pleased: [
    'translateY(5%) scaleY(.92)',
    'translateY(-8%) rotate(-4deg)',
    'translateY(2%)',
  ],
  delighted: [
    'scale(1.06, .88)',
    'translateY(-12%) rotate(-8deg)',
    'scale(1.04, .94)',
    'translateY(-6%) rotate(5deg)',
  ],
  surprised: ['translateY(-8%) scale(1.08)', 'translateY(3%) scale(.98)'],
  concerned: ['rotate(-7deg)', 'rotate(4deg)', 'rotate(-3deg)'],
  alarmed: [
    'translate(-5%, -6%) rotate(-8deg)',
    'rotate(4deg)',
    'rotate(-2deg)',
  ],
} satisfies Record<CompanionMood, string[]>;

function reactionFrames(mood: CompanionMood) {
  const gestures = REACTIONS[mood].map((transform) => ({
    ...SETTLED,
    transform,
  }));
  return [SETTLED, ...gestures, SETTLED];
}

const CLOSED = '1 .28';
const ROUND = '.66 1.35';
const WIDE = '1.09 .93';
const OPEN = '.96 1.34';

function vowelAndPauseFrames(text: string) {
  const shapes = [CLOSED];
  for (const [beat] of text.toLowerCase().matchAll(/[aeiouy]+|[,.!?]+/g)) {
    if (/^[,.!?]/.test(beat)) shapes.push(CLOSED);
    else if (/^[ou]/.test(beat)) shapes.push(ROUND, CLOSED);
    else if (/^[ei]/.test(beat)) shapes.push(WIDE, CLOSED);
    else shapes.push(OPEN, CLOSED);
  }
  return shapes.map((scale) => ({ scale }));
}

export type {
  SpeakingAvatarSpeaker,
  SpeakingAvatarSpeech,
  SpeakingAvatarSpeechArgs,
} from '../companion-voice';

function animatePart(element: HTMLElement, frames: Keyframe[], length: number) {
  const motion = element.animate(frames, length);
  void motion.finished.catch(() => undefined);
  return () => motion.cancel();
}

type CompanionFaceProps = {
  readonly size: number;
  readonly mood: CompanionMood;
  readonly speaking: boolean;
  readonly caption: string | null;
  readonly durationMs: number | null;
  readonly saying: string;
  readonly hushed: boolean;
};

function turn(count: number): 'first' | 'even' | 'odd' {
  if (count === 0) return 'first';
  return count % 2 === 0 ? 'even' : 'odd';
}

function useCompanionMotion(props: CompanionFaceProps) {
  const [nods, setNods] = createSignal(0);
  const reduced = useOptionalReducedMotion();
  const [face, setFace] = createSignal<HTMLElement>();
  const [mouth, setMouth] = createSignal<HTMLElement>();
  createEffect(
    () => ({
      element: face(),
      words: props.saying,
      mood: props.mood,
      hushed: props.hushed,
      reduced: reduced?.(),
    }),
    ({ element, words, hushed, reduced, mood }, before) => {
      if (!element || !words || hushed || words === before?.words)
        return undefined;
      if (before?.words) setNods((count) => count + 1);
      if (reduced) return undefined;
      const length =
        mood === 'delighted' ? duration.celebrate : duration.wobble;
      return animatePart(element, reactionFrames(mood), length);
    }
  );
  createEffect(
    () => ({
      element: reduced?.() ? undefined : mouth(),
      line: props.caption,
      length: props.durationMs,
    }),
    ({ element, line, length }) => {
      if (
        !element ||
        !line ||
        !length ||
        !Number.isFinite(length) ||
        length <= 0
      )
        return undefined;
      return animatePart(element, vowelAndPauseFrames(line), length);
    }
  );
  return { nods, reduced, setFace, setMouth };
}

function CompanionFace(props: CompanionFaceProps): JSX.Element {
  const { nods, reduced, setFace, setMouth } = useCompanionMotion(props);
  return (
    <span
      ref={setFace}
      class={styles['face']}
      style={{ '--companion-art': `url("${robotImage}")` }}
      data-mood={props.mood}
      data-speaking={String(props.speaking)}
      data-nod={turn(nods())}
      data-motion={reduced?.() ? 'reduced' : 'full'}
      data-hushed={String(props.hushed)}
      data-component="CompanionFace"
    >
      <AutomationArt size={iconPixels(props.size)} />
      <For each={['left', 'right', 'mouth']}>
        {(part) => (
          <span class={styles['patch']} data-part={part} aria-hidden="true" />
        )}
      </For>
      <For each={['left', 'right']}>
        {(eye) => (
          <span class={styles['eye']} data-eye={eye} aria-hidden="true">
            <span class={styles['glow']} />
          </span>
        )}
      </For>
      <span
        ref={setMouth}
        class={styles['mouth']}
        data-companion-mouth
        aria-hidden="true"
      />
      <span class={styles['sparks']} aria-hidden="true" />
    </span>
  );
}

const DEFAULT_AVATAR_SIZE = 64;
const SOUND_BADGE_SIZE = 10;

export type SpeakingAvatarProps = Omit<
  JSX.HTMLAttributes<HTMLDivElement>,
  'children' | 'class' | 'style'
> & {
  message: string;
  /** A dialogue event owned by this portrait. */
  prompt?: CompanionPrompt | undefined;
  /** Identifies the displayed position independently of its text. */
  contextKey?: string | undefined;
  /** Rendered above the bubble text (see `SpeechBubble`). */
  header?: JSX.Element | undefined;
  /** Show typing dots while waiting for the first words. */
  bubbleResolving?: boolean | undefined;
  /** Optional presentation binding for standalone previews without a companion provider. */
  speaker?: SpeakingAvatarSpeaker | undefined;
  avatarSize?: number | undefined;
  /** The face the companion makes while it says this. Defaults to `calm`. */
  mood?: CompanionMood | undefined;
  /**
   * A standing remark rather than something new: it is shown, but neither
   * spoken aloud nor nodded at.
   */
  hushed?: boolean | undefined;
  /** Set false to show a purely decorative portrait. */
  speak?: boolean | undefined;
  /** Lines reserved inside the speech bubble. Defaults to `2`. */
  numberOfLines?: number | undefined;
  /** The bubble keeps exactly `numberOfLines` of height (`SpeechBubble`). */
  fixedHeight?: boolean | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

const SILENT: SpeakingAvatarSpeech = {
  isLoading: () => false,
  isSpeaking: () => false,
};

function resolveIndicatorState(
  muted: boolean,
  isSpeaking: boolean
): SoundIndicatorState {
  if (muted) return 'muted';
  if (isSpeaking) return 'playing';
  return 'idle';
}

type AvatarHeadProps = CompanionFaceProps & {
  readonly indicator: SoundIndicatorState;
  readonly label: string;
  readonly onPress: () => void;
  readonly testId: string | undefined;
};

function AvatarHead(props: AvatarHeadProps): JSX.Element {
  return (
    <SdkButton
      class="clickable clickableTint relative self-center rounded-full"
      type="button"
      onClick={() => props.onPress()}
      aria-label={props.label}
      data-testid={props.testId}
    >
      <CompanionFace {...props} />
      <div class="box absolute right-0 bottom-0">
        <SoundIndicator
          state={props.indicator}
          size={SOUND_BADGE_SIZE}
          backgroundColor="surfaceElevated"
          color="text"
          mutedColor="textSecondary"
        />
      </div>
    </SdkButton>
  );
}

function speakingAvatarRest(props: SpeakingAvatarProps) {
  return omit(
    props,
    'message',
    'prompt',
    'contextKey',
    'header',
    'bubbleResolving',
    'speaker',
    'avatarSize',
    'mood',
    'hushed',
    'speak',
    'numberOfLines',
    'fixedHeight',
    'dataSet'
  );
}

function settingsTestId(
  dataSet: ComponentDataSet | undefined
): string | undefined {
  return dataSet?.['testid'] === undefined
    ? undefined
    : `${dataSet['testid']}-settings`;
}

function SpeakingAvatarColumn(
  props: AvatarHeadProps & { readonly hasSpeech: boolean }
): JSX.Element {
  const { t } = useLingui();
  return (
    <div class="box items-center shrink-0">
      <Show
        when={props.hasSpeech}
        fallback={
          <div class="box self-center">
            <CompanionFace {...props} />
          </div>
        }
      >
        <AvatarHead {...props} />
      </Show>
      <P variant="caption">{t`Companion`}</P>
    </div>
  );
}

function CompanionSettings(props: {
  visible: boolean;
  close: () => void;
  muted: boolean;
  setMuted: (value: boolean) => void;
}) {
  const { t } = useLingui();
  return (
    <ResponsiveSurface
      visible={props.visible}
      closeDataSet={{ testid: 'companion-settings-close' }}
      onClose={props.close}
      title={t`Companion settings`}
      size="small"
      presentation="modal"
    >
      <Switch
        dataSet={{ testid: 'companion-mute' }}
        label={t`Mute companion`}
        value={props.muted}
        onValueChange={props.setMuted}
      />
      <P
        variant="caption"
        tone="secondary"
      >{t`Tips stay on screen when the voice is off.`}</P>
    </ResponsiveSurface>
  );
}

function useAvatarSpeech(props: SpeakingAvatarProps) {
  const ambient = useCompanionVoice();
  const screenActive = useScreenActive();
  const voice = useAvatarVoice(() =>
    props.speak === false || !screenActive() ? undefined : props.prompt
  );
  const preview = createMemo(() => ({
    text: props.message,
    contextKey: props.contextKey,
    enabled: false,
  }));
  const speech = untrack(() =>
    props.speak === false
      ? SILENT
      : ambient
        ? voice
        : (props.speaker?.(preview) ?? SILENT)
  );
  const caption = () =>
    speech.isSpeaking() ? (ambient ? voice.caption() : props.message) : null;
  const expression = createMemo<
    Pick<CompanionFaceProps, 'caption' | 'mood' | 'saying' | 'hushed'>
  >((previous) => {
    const line = caption();
    if (line && line === previous?.caption) return previous;
    return {
      caption: line,
      mood: props.bubbleResolving ? 'thinking' : (props.mood ?? 'calm'),
      saying: props.message,
      hushed: props.hushed === true,
    };
  });
  return { speech, caption, expression };
}

/**
 * `SpeakingAvatar` -- the companion's portrait, paired with the speech bubble that
 * holds what it is saying, in sync with TTS playback. Messages arrive as plain,
 * already-translated strings.
 *
 * Audio is injected: pass `speaker` or mount a `CompanionVoiceProvider` above.
 * Without either, or with `speak={false}`, the portrait is decorative. With
 * audio, pressing it opens companion settings, where the persisted mute switch lives.
 *
 * @example
 * ```tsx
 * <SpeakingAvatar message="Your move" speaker={createSpeak} />
 * <SpeakingAvatar message="That wins the queen!" />
 * ```
 */
export function SpeakingAvatar(props: SpeakingAvatarProps): JSX.Element {
  const rest = speakingAvatarRest(props);
  const { t } = useLingui();
  const [muted, setMuted] = useCompanionMuted();
  const [settings, setSettings] = createSignal(false);
  const { speech, caption, expression } = useAvatarSpeech(props);
  return (
    <div
      class="box flex-row items-center px-1 py-2 gap-2 min-w-0"
      {...rest}
      data-muted={String(muted())}
      data-speaking={String(speech.isSpeaking())}
      data-loading={String(speech.isLoading())}
      {...dataAttrs({ component: 'SpeakingAvatar', ...props.dataSet })}
    >
      <SpeakingAvatarColumn
        hasSpeech={speech !== SILENT}
        size={props.avatarSize ?? DEFAULT_AVATAR_SIZE}
        mood={expression().mood}
        speaking={speech.isSpeaking()}
        caption={caption()}
        durationMs={speech.durationMs?.() ?? null}
        saying={expression().saying}
        hushed={expression().hushed}
        indicator={resolveIndicatorState(muted(), speech.isSpeaking())}
        label={t`Companion settings`}
        onPress={() => setSettings(true)}
        testId={settingsTestId(props.dataSet)}
      />
      <CompanionSettings
        visible={settings()}
        close={() => setSettings(false)}
        muted={muted()}
        setMuted={setMuted}
      />
      <SpeechBubble
        text={props.message}
        caption={caption()}
        loading={speech.isLoading() || props.bubbleResolving === true}
        header={props.header}
        numberOfLines={props.numberOfLines}
        fixedHeight={props.fixedHeight}
      />
    </div>
  );
}
