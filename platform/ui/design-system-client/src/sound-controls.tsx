import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  BoltArt,
  HeadphonesArt,
  MicrophoneArt,
  MixerArt,
  MusicArt,
  MutedArt,
  PointerArt,
  SoundArt,
} from '@platform/ui-client/illustration';
import { MenuRow } from '@platform/ui-client/menu-row';
import { RangeControl } from '@platform/ui-client/range-control';
import { SwapText } from '@platform/ui-client/text';
import type { Tracking } from '@platform/ui-semantic-client/semantic-page';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { PreferenceSwitchRow } from './preference-switches';
import { useSoundsControlState } from './private-sounds';

const PERCENT = 100;
const VOLUME_STEP = 5;

export type SoundPreferenceRowsProps = {
  /**
   * How the four kinds of sound are offered. `listed` (the default) shows
   * every switch; `disclosed` keeps them behind one row that says how many
   * are on, for a long page where they are the rarer choice.
   */
  readonly channels?: 'listed' | 'disclosed' | undefined;
  /** Optional `data-*` attributes on the mute toggle row. */
  readonly soundDataSet?: Tracking | undefined;
  /** Optional `data-*` attributes on the mute Switch control. */
  readonly switchDataSet?: Tracking | undefined;
  /** Optional `data-*` attributes on the Game music toggle row. */
  readonly musicDataSet?: Tracking | undefined;
  /** Optional `data-*` attributes on the Game music Switch control. */
  readonly musicSwitchDataSet?: Tracking | undefined;
  /** Optional `data-*` attributes on the volume slider row. */
  readonly volumeDataSet?: Tracking | undefined;
  /** Optional `data-*` attributes on the volume RangeControl. */
  readonly volumeControlDataSet?: Tracking | undefined;
};

function BusToggleRow(props: {
  readonly icon: JSX.Element;
  readonly title: string;
  readonly caption: string;
  readonly muted: () => boolean;
  readonly onToggle: (on: boolean) => void;
  readonly rowTestId: string;
  readonly switchTestId: string;
  readonly rowDataSet?: Tracking | undefined;
  readonly switchDataSet?: Tracking | undefined;
}): JSX.Element {
  return (
    <PreferenceSwitchRow
      title={props.title}
      iconTone="success"
      caption={props.caption}
      leading={
        <Show when={props.muted()} fallback={props.icon}>
          <MutedArt />
        </Show>
      }
      value={!props.muted()}
      onChange={props.onToggle}
      switchDataSet={{ testid: props.switchTestId, ...props.switchDataSet }}
      rowDataSet={{ testid: props.rowTestId, ...props.rowDataSet }}
    />
  );
}

function VolumeRow(props: {
  readonly prefs: ReturnType<typeof useSoundsControlState>;
  readonly rowProps: SoundPreferenceRowsProps;
}): JSX.Element {
  const { t } = useLingui();
  const volume = () => Math.round(props.prefs.masterVolume() * PERCENT);
  const percent = (): string => `${volume()}%`;
  return (
    <MenuRow
      title={t`Volume`}
      iconTone="warning"
      value={
        <span class="inline-grid text-right tabular-nums">
          <span
            class="controlReserve col-start-1 row-start-1"
            data-reserve="100%"
            aria-hidden="true"
          />
          <span class="col-start-1 row-start-1">
            <SwapText>{percent()}</SwapText>
          </span>
        </span>
      }
      leading={
        <Show
          when={props.prefs.muted() || volume() === 0}
          fallback={<MixerArt />}
        >
          <MutedArt />
        </Show>
      }
      caption={
        <RangeControl
          label={t`Volume`}
          min={0}
          max={100}
          step={VOLUME_STEP}
          value={volume()}
          valueText={percent()}
          onInput={(next) => props.prefs.setMasterVolume(next / PERCENT)}
          dataSet={{
            testid: 'settings-volume-control',
            ...props.rowProps.volumeControlDataSet,
          }}
        />
      }
      dataSet={{ testid: 'settings-volume', ...props.rowProps.volumeDataSet }}
    />
  );
}

function BusToggleRows(props: {
  readonly prefs: ReturnType<typeof useSoundsControlState>;
  readonly rowProps: SoundPreferenceRowsProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <BusToggleRow
        icon={<PointerArt />}
        title={t`Interface sounds`}
        caption={t`Quiet tactile clicks for controls`}
        muted={props.prefs.interfaceMuted}
        onToggle={(on) => props.prefs.setInterfaceMuted(!on)}
        rowTestId="settings-interface-sounds"
        switchTestId="settings-interface-sounds-switch"
      />
      <BusToggleRow
        icon={<BoltArt />}
        title={t`Gameplay effects`}
        caption={t`Board moves, captures, and match cues`}
        muted={props.prefs.effectsMuted}
        onToggle={(on) => props.prefs.setEffectsMuted(!on)}
        rowTestId="settings-gameplay-effects"
        switchTestId="settings-gameplay-effects-switch"
      />
      <BusToggleRow
        icon={<MicrophoneArt />}
        title={t`Companion voice`}
        caption={t`Spoken commentary during play`}
        muted={props.prefs.speechMuted}
        onToggle={(on) => props.prefs.setSpeechMuted(!on)}
        rowTestId="settings-companion-speech"
        switchTestId="settings-companion-speech-switch"
      />
      <BusToggleRow
        icon={<MusicArt />}
        title={t`Game music`}
        caption={t`Allow music in games that support it`}
        muted={props.prefs.musicMuted}
        onToggle={(on) => props.prefs.setMusicMuted(!on)}
        rowTestId="settings-music"
        switchTestId="settings-music-switch"
        rowDataSet={props.rowProps.musicDataSet}
        switchDataSet={props.rowProps.musicSwitchDataSet}
      />
    </>
  );
}

const CHANNEL_COUNT = 4;

function DisclosedBusToggleRows(props: {
  readonly prefs: ReturnType<typeof useSoundsControlState>;
  readonly rowProps: SoundPreferenceRowsProps;
}): JSX.Element {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);
  const playing = (): number =>
    [
      props.prefs.interfaceMuted(),
      props.prefs.effectsMuted(),
      props.prefs.speechMuted(),
      props.prefs.musicMuted(),
    ].filter((muted) => !muted).length;
  const summary = (): string =>
    playing() === CHANNEL_COUNT
      ? t`All on`
      : t`${playing()} of ${CHANNEL_COUNT} on`;
  return (
    <>
      <MenuRow
        title={t`Kinds of sound`}
        iconTone="success"
        leading={<HeadphonesArt />}
        value={<SwapText>{summary()}</SwapText>}
        expanded={open()}
        onClick={() => setOpen((shown) => !shown)}
        dataSet={{ testid: 'settings-sound-kinds' }}
      />
      <Show when={open()}>
        <BusToggleRows prefs={props.prefs} rowProps={props.rowProps} />
      </Show>
    </>
  );
}

/**
 * Encapsulated settings rows for master mute, independent interface/gameplay/
 * companion/music toggles, and master volume directly against
 * `DesignSystemProvider` / `SoundsPreferenceProvider`.
 */
export function SoundPreferenceRows(
  props: SoundPreferenceRowsProps
): JSX.Element {
  const { t } = useLingui();
  const prefs = useSoundsControlState();
  return (
    <>
      <PreferenceSwitchRow
        title={t`Sound`}
        iconTone="info"
        leading={
          <Show when={prefs.muted()} fallback={<SoundArt />}>
            <MutedArt />
          </Show>
        }
        value={!prefs.muted()}
        onChange={(on) => prefs.setMuted(!on)}
        switchDataSet={{
          testid: 'sound-effects-switch',
          ...props.switchDataSet,
        }}
        rowDataSet={{ testid: 'settings-sound', ...props.soundDataSet }}
      />
      <Show when={!prefs.muted()}>
        <VolumeRow prefs={prefs} rowProps={props} />
        <Show
          when={props.channels === 'disclosed'}
          fallback={<BusToggleRows prefs={prefs} rowProps={props} />}
        >
          <DisclosedBusToggleRows prefs={prefs} rowProps={props} />
        </Show>
      </Show>
    </>
  );
}
