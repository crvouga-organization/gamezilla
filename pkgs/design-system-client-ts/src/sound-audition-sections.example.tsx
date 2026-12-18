import type { FeedbackDecision } from '@pkgs/sounds-shared-ts/feedback-decision';
import { SEMANTIC_COMPARISON_PAIRS } from '@pkgs/sounds-shared-ts/feedback-taxonomy';
import {
  inspectSemanticEvent,
  SEMANTIC_SOUND_TIERS,
  SEMANTIC_TIER_SPECS,
  type SemanticSoundTier,
  semanticSpecFor,
} from '@pkgs/sounds-shared-ts/semantic-sound';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import type { FeedbackEventId } from '@pkgs/sounds-shared-ts/sounds.generated';
import {
  linearGainToDecibels,
  perceptualVolumeGain,
} from '@pkgs/sounds-shared-ts/volume-curve';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { RangeControl } from '@pkgs/ui-root-client-ts/range-control';
import { Switch } from '@pkgs/ui-root-client-ts/switch';
import { P } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { useSoundsControlState } from './private-sounds';
import { SoundPreferenceRows } from './sound-controls';

export type TraceEntry = {
  readonly id: number;
  readonly label: string;
  readonly tier: string;
  readonly bus: string;
  readonly outcome: 'play' | 'skip';
  readonly reason: string;
  readonly detail: string;
};

export type TriggerEventFn = (
  event: FeedbackEventId,
  options?: {
    readonly actionId?: string;
    readonly label?: string;
    readonly variantSlot?: number;
  }
) => void;

export type PlaySequenceFn = (
  events: readonly FeedbackEventId[],
  gapMs: number,
  prefix: string
) => void;

const VOLUME_PRESETS = [0, 10, 25, 50, 75, 100] as const;

const TIER_REPRESENTATIVE_EVENTS: Readonly<
  Record<SemanticSoundTier, readonly FeedbackEventId[]>
> = {
  silent: ['ui.tab', 'ui.modal-open', 'ui.cancel', 'ui.validation-success'],
  whisper: ['ui.forward', 'ui.back', 'ui.tick', 'ui.step-up', 'ui.step-down'],
  tactile: ['ui.press', 'ui.toggle-on', 'ui.toggle-off', 'ui.commit'],
  action: ['ui.press-primary', 'ui.press-destructive', 'ui.confirm'],
  outcome: [
    'ui.success',
    'ui.delete',
    'ui.connection-restored',
    'game.move',
    'game.card-play',
  ],
  attention: [
    'ui.warning',
    'ui.error',
    'ui.connection-lost',
    'ui.notification',
    'game.capture',
    'game.check',
  ],
  celebration: ['game.checkmate', 'game.puzzle-solved', 'game.win'],
};

const LADDER_SEQUENCE: readonly FeedbackEventId[] = [
  'ui.tab',
  'ui.forward',
  'ui.press',
  'ui.press-primary',
  'ui.success',
  'ui.warning',
  'game.capture',
  'game.win',
];

export function formatDecisionDetail(decision: FeedbackDecision): string {
  const command = decision.commands[0];
  if (command === undefined) {
    return decision.soundId === undefined
      ? 'silent'
      : `${decision.soundId} (${decision.reason})`;
  }
  const db = linearGainToDecibels(command.volume);
  const duckLabel = command.ducked ? ' ducked' : '';
  return `${command.soundId}#${String(command.variantSlot)} gain=${String(command.volume)} (${String(db)} dB)${duckLabel}`;
}

function formatDbLabel(gain: number): string {
  return gain <= 0 ? '-∞ dB' : `${String(linearGainToDecibels(gain))} dB`;
}

function BusSliderRow(props: {
  readonly title: string;
  readonly caption: string;
  readonly value: () => number;
  readonly onChange: (next: number) => void;
}): JSX.Element {
  const pct = () => Math.round(props.value() * 100);
  const gain = () => perceptualVolumeGain(props.value());
  return (
    <MenuRow
      title={props.title}
      caption={`${props.caption} · gain ${gain().toFixed(2)} (${formatDbLabel(gain())})`}
      value={`${String(pct())}%`}
      trailing={
        <div class="w-44">
          <RangeControl
            label={props.title}
            min={0}
            max={100}
            step={5}
            value={pct()}
            valueText={`${String(pct())}%`}
            onInput={(next) => props.onChange(next / 100)}
          />
        </div>
      }
    />
  );
}

function VolumePresetRow(props: {
  readonly masterPct: () => number;
  readonly onPick: (preset: number) => void;
}): JSX.Element {
  const gain = () => perceptualVolumeGain(props.masterPct() / 100);
  return (
    <MenuRow
      title="Perceptual taper presets"
      caption={`Master ${String(props.masterPct())}% -> linear gain ${gain().toFixed(2)} (${formatDbLabel(gain())})`}
      trailing={
        <div class="flex flex-wrap gap-1">
          <For each={VOLUME_PRESETS}>
            {(preset) => (
              <Button
                cue="none"
                size="sm"
                intent={props.masterPct() === preset ? 'primary' : 'neutral'}
                title={`${String(preset)}%`}
                onClick={() => props.onPick(preset)}
              />
            )}
          </For>
        </div>
      }
    />
  );
}

function ContextSwitches(props: {
  readonly theme: () => SoundThemeId;
  readonly onThemeChange: (next: SoundThemeId) => void;
  readonly speechActive: () => boolean;
  readonly onSpeechChange: (on: boolean) => void;
  readonly reducedMotion: () => boolean;
  readonly onReducedMotionChange: (on: boolean) => void;
}): JSX.Element {
  return (
    <>
      <MenuRow
        title="Light theme resin palette"
        caption={`Active sound theme: ${props.theme()}`}
        trailing={
          <Switch
            value={props.theme() === 'light'}
            onValueChange={(on) => props.onThemeChange(on ? 'light' : 'dark')}
            aria-label="Light theme resin palette"
            dataSet={{ testid: 'audition-theme-switch' }}
          />
        }
      />
      <MenuRow
        title="Companion speech active (ducking)"
        caption="Ducks interface to 50%, gameplay effects to 35%, ambience to 25%"
        trailing={
          <Switch
            value={props.speechActive()}
            onValueChange={props.onSpeechChange}
            aria-label="Companion speech active"
            dataSet={{ testid: 'audition-speech-switch' }}
          />
        }
      />
      <MenuRow
        title="Reduced motion mode"
        caption="Mutes interface and ambience buses while preserving gameplay cues"
        trailing={
          <Switch
            value={props.reducedMotion()}
            onValueChange={props.onReducedMotionChange}
            aria-label="Reduced motion mode"
            dataSet={{ testid: 'audition-reduced-motion-switch' }}
          />
        }
      />
    </>
  );
}

export function MixAndCurveSection(props: {
  readonly theme: () => SoundThemeId;
  readonly onThemeChange: (next: SoundThemeId) => void;
  readonly speechActive: () => boolean;
  readonly onSpeechChange: (on: boolean) => void;
  readonly reducedMotion: () => boolean;
  readonly onReducedMotionChange: (on: boolean) => void;
  readonly isLiveBrowser: boolean;
  readonly triggerEvent: TriggerEventFn;
}): JSX.Element {
  const prefs = useSoundsControlState();
  return (
    <MenuSection
      title="Mix, Perceptual Volume Curve & Context"
      description={
        props.isLiveBrowser
          ? 'Live Web Audio active — quadratic taper (level²) scales 50% to -12 dB and isolates Interface, Gameplay, and Ambience buses.'
          : 'Headless preview audio active — all routing, perceptual scaling, and traces run identically.'
      }
    >
      <VolumePresetRow
        masterPct={() => Math.round(prefs.masterVolume() * 100)}
        onPick={(preset) => {
          prefs.setMasterVolume(preset / 100);
          props.triggerEvent('ui.press-primary', {
            label: `volume.${String(preset)}%`,
          });
        }}
      />
      <ContextSwitches
        theme={props.theme}
        onThemeChange={props.onThemeChange}
        speechActive={props.speechActive}
        onSpeechChange={props.onSpeechChange}
        reducedMotion={props.reducedMotion}
        onReducedMotionChange={props.onReducedMotionChange}
      />
      <SoundPreferenceRows />
      <BusSliderRow
        title="Interface bus trim"
        caption="All ui.* clicks, confirms, errors, connectivity & presence"
        value={prefs.interfaceVolume}
        onChange={prefs.setInterfaceVolume}
      />
      <BusSliderRow
        title="Gameplay effects bus trim"
        caption="All game.* board contacts, impacts, turns & milestones"
        value={prefs.effectsVolume}
        onChange={prefs.setEffectsVolume}
      />
      <BusSliderRow
        title="Ambience bus trim"
        caption="Looping background soundscapes"
        value={prefs.ambienceVolume}
        onChange={prefs.setAmbienceVolume}
      />
    </MenuSection>
  );
}

function TierRow(props: {
  readonly tier: SemanticSoundTier;
  readonly theme: () => SoundThemeId;
  readonly triggerEvent: TriggerEventFn;
}): JSX.Element {
  const spec = () => SEMANTIC_TIER_SPECS[props.tier];
  const samples = () => TIER_REPRESENTATIVE_EVENTS[props.tier];
  const dbLabel = () =>
    spec().gain === 0 ? '-∞ dB' : `${String(spec().relativeDb)} dB`;
  return (
    <MenuRow
      title={`${String(spec().rank)}. ${spec().label} (${props.tier}) · ${dbLabel()}`}
      caption={`${spec().summary} · tier gain ${String(Math.round(spec().gain * 100))}% · quiet ${String(spec().defaultQuietMs)}ms`}
      trailing={
        <div class="flex flex-wrap items-center gap-1">
          <For each={samples()}>
            {(event) => {
              const info = () => inspectSemanticEvent(event, props.theme());
              const rms = () =>
                info().effectiveRmsDb === null
                  ? 'silent'
                  : `${String(info().effectiveRmsDb)} dB`;
              return (
                <Button
                  cue="none"
                  size="sm"
                  title={`${semanticSpecFor(event).label} (${rms()})`}
                  onClick={() => props.triggerEvent(event)}
                />
              );
            }}
          </For>
        </div>
      }
    />
  );
}

export function TierLadderSection(props: {
  readonly theme: () => SoundThemeId;
  readonly triggerEvent: TriggerEventFn;
  readonly playSequence: PlaySequenceFn;
}): JSX.Element {
  return (
    <MenuSection
      title="7-Tier Semantic Loudness Ladder"
      description="Every event maps to one semantic tier; family gain multiplies tier gain so loudness steps smoothly without blasts."
    >
      <MenuRow
        title="Audition monotonic ladder"
        caption="Plays Silent -> Whisper -> Tactile -> Action -> Outcome -> Attention -> Capture -> Celebration"
        trailing={
          <Button
            cue="none"
            size="sm"
            intent="primary"
            title="Play 7-tier ladder"
            onClick={() => props.playSequence(LADDER_SEQUENCE, 480, 'ladder')}
          />
        }
      />
      <For each={SEMANTIC_SOUND_TIERS}>
        {(tier) => (
          <TierRow
            tier={tier}
            theme={props.theme}
            triggerEvent={props.triggerEvent}
          />
        )}
      </For>
    </MenuSection>
  );
}

export function PairedComparisonsSection(props: {
  readonly theme: () => SoundThemeId;
  readonly triggerEvent: TriggerEventFn;
  readonly playSequence: PlaySequenceFn;
}): JSX.Element {
  return (
    <MenuSection
      title="Paired Comparisons & Action-Sound Fit"
      description="Verify directional symmetry, contrast between opposite actions, and emotional valence across UI and gameplay."
    >
      <For each={SEMANTIC_COMPARISON_PAIRS}>
        {(pair) => (
          <MenuRow
            title={pair.title}
            caption={pair.principle}
            trailing={
              <div class="flex flex-wrap items-center gap-1">
                <Button
                  cue="none"
                  size="sm"
                  intent="primary"
                  title="Play sequence"
                  onClick={() => props.playSequence(pair.events, 420, pair.id)}
                />
                <For each={pair.events}>
                  {(event) => {
                    const info = () =>
                      inspectSemanticEvent(event, props.theme());
                    const detail = () =>
                      info().soundId === null
                        ? 'silent'
                        : `${String(info().effectiveRmsDb)} dB`;
                    return (
                      <Button
                        cue="none"
                        size="sm"
                        title={`${semanticSpecFor(event).label} (${detail()})`}
                        onClick={() => props.triggerEvent(event)}
                      />
                    );
                  }}
                </For>
              </div>
            }
          />
        )}
      </For>
    </MenuSection>
  );
}

export function DecisionTraceSection(props: {
  readonly entries: () => readonly TraceEntry[];
  readonly onClear: () => void;
}): JSX.Element {
  return (
    <MenuSection
      title="Live Decision Trace"
      description="Inspects every occurrence: semantic tier, bus routing, take selection, effective gain/dB, and skip reason."
    >
      <MenuRow
        title="Trace log"
        caption={`${String(props.entries().length)} recent decision(s)`}
        trailing={
          <Button
            cue="none"
            size="sm"
            title="Clear trace"
            onClick={props.onClear}
          />
        }
      />
      <div class="box gap-1 px-4 py-2" data-testid="audition-trace">
        <Show
          when={props.entries().length > 0}
          fallback={
            <P>
              Click any control or event above to inspect live audio routing.
            </P>
          }
        >
          <For each={props.entries()}>
            {(item) => (
              <P>
                {`${item.outcome.toUpperCase()} [${item.reason}] (${item.tier}/${item.bus}) ${item.label} -> ${item.detail}`}
              </P>
            )}
          </For>
        </Show>
      </div>
    </MenuSection>
  );
}
