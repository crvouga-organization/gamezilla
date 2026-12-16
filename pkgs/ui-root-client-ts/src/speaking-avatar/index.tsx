import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { createMemo, createSignal, For, omit, Show, untrack } from 'solid-js';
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
import styles from './companion-face.module.css';
import {
  type CompanionFaceProps,
  useCompanionMotion,
} from './companion-motion';
import type { CompanionMood } from './speech-choreography';

export type {
  SpeakingAvatarSpeaker,
  SpeakingAvatarSpeech,
  SpeakingAvatarSpeechArgs,
} from '../companion-voice';
export { useCompanionMuted } from '../companion-voice';
export type { CompanionMood };

function turn(count: number): 'first' | 'even' | 'odd' {
  if (count === 0) return 'first';
  return count % 2 === 0 ? 'even' : 'odd';
}

function VisorEye(props: { readonly eye: 'left' | 'right' }): JSX.Element {
  return (
    <span class={styles['eye']} data-eye={props.eye} aria-hidden="true">
      <svg class={styles['eyeSvg']} viewBox="0 0 24 36" fill="none">
        <rect
          class={styles['eyeFill']}
          x="2"
          y="2"
          width="20"
          height="32"
          rx="10"
        />
        <circle class={styles['eyeGlint']} cx="8.5" cy="10.5" r="2.6" />
        <path
          class={styles['eyeHappyArc']}
          d="M3 22 Q12 8 21 22"
          stroke="currentColor"
          stroke-width="5.5"
          stroke-linecap="round"
          fill="none"
        />
      </svg>
    </span>
  );
}

function MouthSvg(): JSX.Element {
  return (
    <svg class={styles['mouthSvg']} viewBox="0 0 40 20" fill="none">
      <rect
        class={styles['mouthOpening']}
        x="4"
        y="3"
        width="32"
        height="14"
        rx="7"
      />
      <rect
        class={styles['mouthLipTop']}
        x="11"
        y="4.5"
        width="18"
        height="2.2"
        rx="1.1"
      />
      <path
        class={styles['mouthLine']}
        d="M9 10.5 Q20 14.5 31 10.5"
        stroke="currentColor"
        stroke-width="3.2"
        stroke-linecap="round"
        fill="none"
      />
      <path
        class={styles['mouthConcernLine']}
        d="M10 13 Q20 8.5 30 13"
        stroke="currentColor"
        stroke-width="3"
        stroke-linecap="round"
        fill="none"
      />
    </svg>
  );
}

function CompanionFace(props: CompanionFaceProps): JSX.Element {
  const { nods, reduced, choreographed, setFace, setMouth, setCrown } =
    useCompanionMotion(props);
  return (
    <span
      ref={setFace}
      class={styles['face']}
      style={{ '--companion-art': `url("${robotImage}")` }}
      data-mood={props.mood}
      data-speaking={String(props.speaking)}
      data-choreographed={String(choreographed())}
      data-nod={turn(nods())}
      data-motion={reduced?.() ? 'reduced' : 'full'}
      data-hushed={String(props.hushed)}
      data-component="CompanionFace"
    >
      <AutomationArt size={iconPixels(props.size)} />
      <span
        ref={setCrown}
        class={styles['crown']}
        data-companion-crown
        aria-hidden="true"
      />
      <For each={['left', 'right', 'mouth']}>
        {(part) => (
          <span class={styles['patch']} data-part={part} aria-hidden="true" />
        )}
      </For>
      <VisorEye eye="left" />
      <VisorEye eye="right" />
      <span
        ref={setMouth}
        class={styles['mouth']}
        data-companion-mouth
        aria-hidden="true"
      >
        <MouthSvg />
      </span>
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
  const activePrompt = createMemo<CompanionPrompt | undefined>(() => {
    if (props.speak === false || props.hushed === true || !screenActive())
      return undefined;
    const prompt = props.prompt;
    if (!prompt) return undefined;
    return prompt.message !== undefined
      ? prompt
      : { ...prompt, message: props.message };
  });
  const voice = useAvatarVoice(activePrompt);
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
  const displayedText = () =>
    caption() ?? (ambient ? voice.settledText() : null) ?? props.message;
  const expression = createMemo<
    Pick<CompanionFaceProps, 'caption' | 'mood' | 'saying' | 'hushed'>
  >((previous) => {
    const line = caption();
    if (line && line === previous?.caption) return previous;
    return {
      caption: line,
      mood: props.bubbleResolving ? 'thinking' : (props.mood ?? 'calm'),
      saying: displayedText(),
      hushed: props.hushed === true,
    };
  });
  return { speech, caption, displayedText, expression };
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
  const { speech, caption, displayedText, expression } = useAvatarSpeech(props);
  return (
    <div
      class="box flex-row items-center px-1 py-2 gap-3 min-w-0"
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
        envelope={speech.envelope?.() ?? null}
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
        text={displayedText()}
        caption={caption()}
        speaking={speech.isSpeaking()}
        loading={speech.isLoading() || props.bubbleResolving === true}
        header={props.header}
        numberOfLines={props.numberOfLines}
        fixedHeight={props.fixedHeight}
      />
    </div>
  );
}
