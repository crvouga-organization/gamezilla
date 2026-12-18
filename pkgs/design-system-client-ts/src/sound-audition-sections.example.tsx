import { useSoundsPreference } from '@pkgs/sounds-client-ts/solid';
import {
  SEMANTIC_COMPARISON_PAIRS,
  type SemanticComparisonPair,
} from '@pkgs/sounds-shared-ts/feedback-taxonomy';
import {
  inspectSemanticEvent,
  SEMANTIC_SOUND_TIERS,
  SEMANTIC_TIER_SPECS,
  type SemanticSoundTier,
} from '@pkgs/sounds-shared-ts/semantic-sound';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import type { FeedbackEventId } from '@pkgs/sounds-shared-ts/sounds.generated';
import {
  linearGainToDecibels,
  perceptualVolumeGain,
} from '@pkgs/sounds-shared-ts/volume-curve';
import { Badge, type BadgeIntent } from '@pkgs/ui-root-client-ts/badge';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { Switch } from '@pkgs/ui-root-client-ts/switch';
import { Code, P } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { SoundPreferenceRows } from './sound-controls';

export type TraceEntry = {
  readonly id: number;
  readonly label: string;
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
  name: string,
  events: readonly FeedbackEventId[],
  gapMs: number
) => void;

const VOLUME_PRESETS = [0, 0.1, 0.25, 0.5, 0.75, 1] as const;

export const TIER_BADGE_INTENT: Readonly<
  Record<SemanticSoundTier, BadgeIntent>
> = {
  silent: 'neutral',
  whisper: 'info',
  tactile: 'neutral',
  action: 'brand',
  outcome: 'success',
  attention: 'warning',
  celebration: 'reward',
};

const TIER_REPRESENTATIVES: Readonly<
  Record<SemanticSoundTier, readonly FeedbackEventId[]>
> = {
  silent: ['ui.tab', 'ui.modal-open', 'ui.cancel', 'ui.validation-success'],
  whisper: ['ui.forward', 'ui.back', 'ui.tick', 'ui.step-up'],
  tactile: ['ui.press', 'ui.toggle-on', 'ui.toggle-off', 'ui.commit'],
  action: ['ui.press-primary', 'ui.press-destructive', 'ui.retry'],
  outcome: ['ui.success', 'ui.copy', 'ui.delete', 'game.move'],
  attention: [
    'ui.warning',
    'ui.error',
    'ui.connection-lost',
    'ui.notification',
    'game.capture',
  ],
  celebration: ['game.checkmate', 'game.puzzle-solved', 'game.win'],
};

const TIER_LADDER_SEQUENCE: readonly FeedbackEventId[] = [
  'ui.tab',
  'ui.forward',
  'ui.press',
  'ui.press-primary',
  'ui.success',
  'ui.warning',
  'game.win',
];

function formatPercent(level: number): string {
  return `${String(Math.round(level * 100))}%`;
}

function formatDb(gain: number): string {
  if (gain <= 0) return '-inf dB';
  return `${linearGainToDecibels(gain).toFixed(1)} dB`;
}

export function AuditionBlock(props: {
  readonly title: string;
  readonly caption?: string | undefined;
  readonly badge?: string | undefined;
  readonly badgeIntent?: BadgeIntent | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <div class="panelRule box gap-2 px-4 py-3 min-w-0">
      <div class="box gap-1 min-w-0">
        <div class="box flex-row flex-wrap items-center justify-between gap-2 min-w-0">
          <P variant="rowTitle">{props.title}</P>
          <Show when={props.badge}>
            {(badge) => (
              <Badge
                size="sm"
                intent={props.badgeIntent ?? 'neutral'}
                label={badge()}
              />
            )}
          </Show>
        </div>
        <Show when={props.caption}>
          {(caption) => (
            <P variant="caption" tone="secondary">
              {caption()}
            </P>
          )}
        </Show>
      </div>
      <div class="box flex-row flex-wrap items-center gap-2 min-w-0">
        {props.children}
      </div>
    </div>
  );
}

function VolumePresetsRow(props: {
  readonly onTriggerEvent: TriggerEventFn;
}): JSX.Element {
  const pref = useSoundsPreference();
  const masterGain = () => perceptualVolumeGain(pref.masterVolume());
  return (
    <AuditionBlock
      title="Master perceptual curve presets"
      badge={`${formatPercent(pref.masterVolume())} · ${formatDb(masterGain())}`}
      badgeIntent="brand"
      caption={`Quadratic taper (level^2): slider ${formatPercent(pref.masterVolume())} -> linear gain ${masterGain().toFixed(3)}. Click any preset to hear ui.press-primary at that level.`}
    >
      <For each={VOLUME_PRESETS}>
        {(level) => (
          <Button
            cue="none"
            size="sm"
            variant={
              Math.abs(pref.masterVolume() - level) < 0.01 ? 'solid' : 'outline'
            }
            title={formatPercent(level)}
            onClick={() => {
              pref.setMuted(false);
              pref.setMasterVolume(level);
              props.onTriggerEvent('ui.press-primary', {
                label: `curve@${formatPercent(level)}`,
              });
            }}
          />
        )}
      </For>
    </AuditionBlock>
  );
}

export function MixAndCurveSection(props: {
  readonly theme: () => SoundThemeId;
  readonly onThemeChange: (next: SoundThemeId) => void;
  readonly reducedMotion: () => boolean;
  readonly onReducedMotionChange: (reduced: boolean) => void;
  readonly speechActive: () => boolean;
  readonly onSpeechChange: (on: boolean) => void;
  readonly onTriggerEvent: TriggerEventFn;
}): JSX.Element {
  return (
    <MenuSection
      title="Mix, perceptual curve & context"
      footer="50% maps to -12 dB (roughly half as loud perceptually), 25% to -24 dB, and 10% to -40 dB."
    >
      <VolumePresetsRow onTriggerEvent={props.onTriggerEvent} />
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
        caption="Ducks interface to 50%, gameplay effects to 35%, and ambience to 25%"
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
        title="Reduced motion"
        caption="Silences interface & ambience cues while preserving core gameplay feedback"
        trailing={
          <Switch
            value={props.reducedMotion()}
            onValueChange={props.onReducedMotionChange}
            aria-label="Reduced motion"
            dataSet={{ testid: 'audition-reduced-motion-switch' }}
          />
        }
      />
      <SoundPreferenceRows />
    </MenuSection>
  );
}

function TierRow(props: {
  readonly tier: SemanticSoundTier;
  readonly theme: () => SoundThemeId;
  readonly onTriggerEvent: TriggerEventFn;
}): JSX.Element {
  const spec = () => SEMANTIC_TIER_SPECS[props.tier];
  const samples = () => TIER_REPRESENTATIVES[props.tier];
  const badgeLabel = () =>
    spec().tier === 'silent'
      ? 'gain 0.00 · mute'
      : `gain ${spec().gain.toFixed(2)} · ${spec().relativeDb.toFixed(1)} dB`;
  return (
    <AuditionBlock
      title={`${String(spec().rank)}. ${spec().label}`}
      caption={spec().summary}
      badge={badgeLabel()}
      badgeIntent={TIER_BADGE_INTENT[props.tier]}
    >
      <For each={samples()}>
        {(event) => {
          const info = () => inspectSemanticEvent(event, props.theme());
          return (
            <Button
              cue="none"
              size="sm"
              variant="outline"
              title={
                info().effectiveRmsDb === null
                  ? `${event} (silent)`
                  : `${event} (${info().effectiveRmsDb} dB)`
              }
              onClick={() => props.onTriggerEvent(event)}
            />
          );
        }}
      </For>
    </AuditionBlock>
  );
}

export function TierLadderSection(props: {
  readonly theme: () => SoundThemeId;
  readonly onTriggerEvent: TriggerEventFn;
  readonly onPlaySequence: PlaySequenceFn;
}): JSX.Element {
  return (
    <MenuSection
      title="7-tier semantic loudness ladder"
      footer="Strictly monotonic acoustic scale from intentional silence up to full-ceiling match celebrations."
    >
      <AuditionBlock
        title="Audition full ladder (Silent -> Celebration)"
        caption="Plays one representative event from each of the 7 tiers 650ms apart to verify monotonic scaling by ear."
      >
        <Button
          cue="none"
          size="sm"
          title="Play 7-tier ladder"
          onClick={() =>
            props.onPlaySequence('ladder', TIER_LADDER_SEQUENCE, 650)
          }
        />
      </AuditionBlock>
      <For each={SEMANTIC_SOUND_TIERS}>
        {(tier) => (
          <TierRow
            tier={tier}
            theme={props.theme}
            onTriggerEvent={props.onTriggerEvent}
          />
        )}
      </For>
    </MenuSection>
  );
}

function ComparisonPairRow(props: {
  readonly pair: SemanticComparisonPair;
  readonly theme: () => SoundThemeId;
  readonly onTriggerEvent: TriggerEventFn;
  readonly onPlaySequence: PlaySequenceFn;
}): JSX.Element {
  return (
    <AuditionBlock
      title={props.pair.title}
      caption={props.pair.principle}
      badge={`${String(props.pair.events.length)} cues`}
    >
      <Button
        cue="none"
        size="sm"
        title="Play sequence"
        onClick={() =>
          props.onPlaySequence(props.pair.id, props.pair.events, 520)
        }
      />
      <For each={props.pair.events}>
        {(event) => {
          const info = () => inspectSemanticEvent(event, props.theme());
          return (
            <Button
              cue="none"
              size="sm"
              variant="outline"
              title={
                info().soundId === null
                  ? `${event} (silent)`
                  : `${event} · ${info().spec.tier} (${info().effectiveGain.toFixed(2)})`
              }
              onClick={() => props.onTriggerEvent(event)}
            />
          );
        }}
      </For>
    </AuditionBlock>
  );
}

export function PairedComparisonsSection(props: {
  readonly theme: () => SoundThemeId;
  readonly onTriggerEvent: TriggerEventFn;
  readonly onPlaySequence: PlaySequenceFn;
}): JSX.Element {
  return (
    <MenuSection
      title="Paired contrast audits"
      footer="12 side-by-side audits verifying symmetry, directionality, valence matching, and cross-domain consistency."
    >
      <For each={SEMANTIC_COMPARISON_PAIRS}>
        {(pair) => (
          <ComparisonPairRow
            pair={pair}
            theme={props.theme}
            onTriggerEvent={props.onTriggerEvent}
            onPlaySequence={props.onPlaySequence}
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
      title="Live decision trace"
      footer="Shows the exact resolved sound family, variant slot, effective gain, ducking state, or silence reason."
    >
      <MenuRow
        title="Recent audio decisions"
        caption={`${String(props.entries().length)} recorded event(s)`}
        trailing={
          <Button
            cue="none"
            size="sm"
            variant="outline"
            title="Clear trace"
            onClick={props.onClear}
          />
        }
      />
      <div class="box px-4 py-3 gap-2 min-w-0" data-testid="audition-trace">
        <For
          each={props.entries()}
          fallback={
            <P variant="caption" tone="secondary">
              Click any event, pair, or live control to inspect its audio
              decision.
            </P>
          }
        >
          {(item) => (
            <div class="box flex-row flex-wrap items-center gap-2 min-w-0">
              <Badge
                size="sm"
                intent={item.outcome === 'play' ? 'success' : 'neutral'}
                label={item.outcome.toUpperCase()}
              />
              <Code>{item.label}</Code>
              <P variant="caption" tone="secondary">
                {`[${item.reason}] ${item.detail}`}
              </P>
            </div>
          )}
        </For>
      </div>
    </MenuSection>
  );
}
