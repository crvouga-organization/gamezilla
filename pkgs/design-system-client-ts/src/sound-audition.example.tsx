import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useOptionalSoundEngine } from '@pkgs/sounds-client-ts/solid';
import type { FeedbackDecision } from '@pkgs/sounds-shared-ts/feedback-decision';
import {
  type FeedbackEventId,
  type SoundId,
  sounds,
} from '@pkgs/sounds-shared-ts/sounds.generated';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { H1, H2 } from '@pkgs/ui-root-client-ts/heading';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import type { JSX } from '@solidjs/web';
import { createSignal, For, onCleanup, Show } from 'solid-js';
import type { SoundAuditionHostControls } from './sound-audition';
import { CompleteCatalogSection } from './sound-audition-catalog.example';
import { LiveComponentsSection } from './sound-audition-playground.example';
import {
  AuditionBlock,
  DecisionTraceSection,
  MixAndCurveSection,
  PairedComparisonsSection,
  type PlaySequenceFn,
  TierLadderSection,
  type TraceEntry,
  type TriggerEventFn,
} from './sound-audition-sections.example';

export type AuditionView =
  | 'console'
  | 'pairs'
  | 'components'
  | 'catalog'
  | 'journeys';

const VIEW_HEADER: Readonly<
  Record<AuditionView, { readonly title: string; readonly subtitle: string }>
> = {
  console: {
    title: 'Semantic Sound Design System',
    subtitle:
      'Perceptual volume curve, bus isolation, and 7-tier loudness ladder',
  },
  pairs: {
    title: 'Paired Contrast Audits',
    subtitle:
      'Symmetric navigation, directional controls, valence matching, and escalation',
  },
  components: {
    title: 'Live Component Playground',
    subtitle:
      'Real design-system controls wired directly to the semantic sound engine',
  },
  catalog: {
    title: 'Complete Semantic Event Catalog',
    subtitle:
      'Every UI, gameplay, and ambience event with live audition and variant takes',
  },
  journeys: {
    title: 'Journeys, Ambience & Stress Checks',
    subtitle:
      'Choreographed game arcs, ocean ambience ducking, burst cooldowns, and silent baseline',
  },
};

const SILENT_BASELINE_EVENTS: readonly FeedbackEventId[] = [
  'ui.tab',
  'ui.modal-open',
  'ui.menu-open',
  'ui.cancel',
  'ui.validation-success',
  'game.clock-tick',
  'game.steer',
];

const CHESS_ARC_EVENTS: readonly FeedbackEventId[] = [
  'game.game-start',
  'game.select',
  'game.move',
  'game.capture',
  'game.check',
  'game.checkmate',
  'game.win',
];

const BATTLESHIP_ARC_EVENTS: readonly FeedbackEventId[] = [
  'game.sonar-ping',
  'game.shot-fired',
  'game.miss',
  'game.shot-fired',
  'game.hit',
  'game.sunk',
  'game.win',
];

const CARDS_ARC_EVENTS: readonly FeedbackEventId[] = [
  'game.card-deal',
  'game.card-play',
  'game.trick-taken',
  'game.hearts-broken',
  'game.queen-of-spades',
  'game.shoot-the-moon',
];

function formatDecisionDetail(decision: FeedbackDecision): string {
  const command = decision.commands[0];
  if (command === undefined) {
    return decision.soundId === undefined
      ? 'silent'
      : `${decision.soundId} (${decision.reason})`;
  }
  const duckLabel = command.ducked ? ' ducked' : '';
  return `${command.soundId}#${String(command.variantSlot)} vol=${command.volume.toFixed(3)}${duckLabel}`;
}

function TimedJourneysBlock(props: {
  readonly playSequence: PlaySequenceFn;
  readonly onStreak: () => void;
}): JSX.Element {
  return (
    <AuditionBlock
      title="Timed game journeys"
      caption="Audition full dynamic arcs spaced cleanly in real time."
    >
      <Button
        cue="none"
        size="sm"
        title="Chess arc"
        onClick={() => props.playSequence('chess', CHESS_ARC_EVENTS, 580)}
      />
      <Button
        cue="none"
        size="sm"
        title="Battleship arc"
        onClick={() => props.playSequence('naval', BATTLESHIP_ARC_EVENTS, 520)}
      />
      <Button
        cue="none"
        size="sm"
        title="Cards arc"
        onClick={() => props.playSequence('cards', CARDS_ARC_EVENTS, 540)}
      />
      <Button
        cue="none"
        size="sm"
        title="8-step puzzle streak"
        onClick={props.onStreak}
      />
    </AuditionBlock>
  );
}

function AmbienceAndStressBlock(props: {
  readonly ambiencePlaying: () => boolean;
  readonly onToggleAmbience: () => void;
  readonly onBurst: () => void;
  readonly onEchoCheck: () => void;
}): JSX.Element {
  return (
    <AuditionBlock
      title="Ocean ambience loop & stress tests"
      caption="Toggle Battleship ocean bed (try turning on Companion speech ducking above), or verify burst cooldown & offline echo dedup."
    >
      <Button
        cue="none"
        size="sm"
        variant={props.ambiencePlaying() ? 'solid' : 'outline'}
        title={
          props.ambiencePlaying()
            ? 'Stop ocean ambience'
            : 'Play ocean ambience'
        }
        onClick={props.onToggleAmbience}
      />
      <Button
        cue="none"
        size="sm"
        variant="outline"
        title="5x Rapid moves"
        onClick={props.onBurst}
      />
      <Button
        cue="none"
        size="sm"
        variant="outline"
        title="Offline echo check"
        onClick={props.onEchoCheck}
      />
    </AuditionBlock>
  );
}

function JourneysSection(props: {
  readonly triggerEvent: TriggerEventFn;
  readonly playSequence: PlaySequenceFn;
  readonly onStreak: () => void;
  readonly onBurst: () => void;
  readonly onEchoCheck: () => void;
  readonly ambiencePlaying: () => boolean;
  readonly onToggleAmbience: () => void;
}): JSX.Element {
  return (
    <MenuSection
      title="Choreographed journeys, ambience & stress checks"
      footer="Click any journey or stress test and watch the Live decision trace below."
    >
      <TimedJourneysBlock
        playSequence={props.playSequence}
        onStreak={props.onStreak}
      />
      <AmbienceAndStressBlock
        ambiencePlaying={props.ambiencePlaying}
        onToggleAmbience={props.onToggleAmbience}
        onBurst={props.onBurst}
        onEchoCheck={props.onEchoCheck}
      />
      <AuditionBlock
        title="Silent baseline verification"
        caption="Intentional silent chrome & high-frequency cues must report silent-event with zero audio output."
      >
        <For each={SILENT_BASELINE_EVENTS}>
          {(event) => (
            <Button
              cue="none"
              size="sm"
              variant="outline"
              title={event}
              onClick={() => props.triggerEvent(event)}
            />
          )}
        </For>
      </AuditionBlock>
    </MenuSection>
  );
}

function createDeckScheduler(
  timers: ReturnType<typeof useTimers>,
  triggerEvent: TriggerEventFn
) {
  let activeHandles: unknown[] = [];
  const cancelAll = (): void => {
    for (const handle of activeHandles) timers.clearTimeout(handle);
    activeHandles = [];
  };
  onCleanup(cancelAll);
  const schedule = (fn: () => void, delayMs: number): void => {
    if (delayMs <= 0) {
      fn();
      return;
    }
    const handle = timers.setTimeout(() => {
      activeHandles = activeHandles.filter((item) => item !== handle);
      fn();
    }, delayMs);
    activeHandles.push(handle);
  };
  const playSequence: PlaySequenceFn = (name, events, gapMs) => {
    cancelAll();
    events.forEach((event, index) => {
      schedule(
        () => triggerEvent(event, { label: `${name}:${event}` }),
        index * gapMs
      );
    });
  };
  const runStreak = (): void => {
    cancelAll();
    for (let step = 0; step < 8; step += 1) {
      schedule(
        () =>
          triggerEvent('game.combo', {
            label: `streak#${String(step + 1)}`,
            variantSlot: step,
          }),
        step * 300
      );
    }
  };
  return { playSequence, runStreak };
}

function createAmbienceToggle(
  engine: ReturnType<typeof useOptionalSoundEngine>,
  appendTrace: (entry: Omit<TraceEntry, 'id'>) => void
) {
  const [ambiencePlaying, setAmbiencePlaying] = createSignal(false);
  let stopAmbience: (() => void) | null = null;
  onCleanup(() => {
    stopAmbience?.();
    stopAmbience = null;
  });
  const toggleAmbience = (): void => {
    if (stopAmbience !== null) {
      stopAmbience();
      stopAmbience = null;
      setAmbiencePlaying(false);
      appendTrace({
        label: 'ambience.battleship-ocean',
        outcome: 'skip',
        reason: 'stopped',
        detail: 'ocean loop stopped',
      });
      return;
    }
    stopAmbience = engine?.().startMusic('ambience.ocean') ?? null;
    setAmbiencePlaying(stopAmbience !== null);
    appendTrace({
      label: 'ambience.battleship-ocean',
      outcome: 'play',
      reason: 'ambience-loop',
      detail: 'ambience.ocean started',
    });
  };
  return { ambiencePlaying, toggleAmbience };
}

function createStressRunners(
  triggerEvent: TriggerEventFn,
  nextId: () => number
) {
  return {
    onBurst: () => {
      for (let i = 0; i < 5; i += 1) {
        triggerEvent('game.move', { label: `burst.move#${String(i + 1)}` });
      }
    },
    onEchoCheck: () => {
      const id = `offline-move-${String(nextId())}`;
      triggerEvent('game.capture', { actionId: id, label: 'offline.local' });
      triggerEvent('game.capture', { actionId: id, label: 'reconnect.echo1' });
      triggerEvent('game.capture', { actionId: id, label: 'reconnect.echo2' });
      triggerEvent('game.move', {
        actionId: `${id}-next`,
        label: 'next.genuine.move',
      });
    },
  };
}

function useDeckController() {
  const engine = useOptionalSoundEngine();
  const timers = useTimers();
  const [speechActive, setSpeechActive] = createSignal(false);
  const [trace, setTrace] = createSignal<readonly TraceEntry[]>([]);
  let seq = 0;
  const appendTrace = (entry: Omit<TraceEntry, 'id'>): void => {
    seq += 1;
    setTrace((prev) => [{ ...entry, id: seq }, ...prev].slice(0, 18));
  };
  const triggerEvent: TriggerEventFn = (event, options) => {
    const decision = engine?.().playEvent(event, {
      actionId: options?.actionId,
      variantSlot: options?.variantSlot,
    });
    if (decision === undefined) return;
    appendTrace({
      label: options?.label ?? event,
      outcome: decision.outcome,
      reason: decision.reason,
      detail: formatDecisionDetail(decision),
    });
  };
  const triggerVariant = (id: SoundId, slot: number): void => {
    engine?.().play(id, { variantSlot: slot });
    appendTrace({
      label: `${id}/${String(slot)}`,
      outcome: 'play',
      reason: 'audition-take',
      detail: `gain=${sounds.get(id).gain.toFixed(3)}`,
    });
  };
  const scheduler = createDeckScheduler(timers, triggerEvent);
  const ambience = createAmbienceToggle(engine, appendTrace);
  const stress = createStressRunners(triggerEvent, () => seq + 1);
  return {
    speechActive,
    setSpeech: (on: boolean) => {
      setSpeechActive(on);
      engine?.().setSpeechActive(on);
    },
    ...ambience,
    ...stress,
    trace,
    clearTrace: () => setTrace([]),
    triggerEvent,
    triggerVariant,
    playSequence: scheduler.playSequence,
    runStreak: scheduler.runStreak,
  };
}

function AuditionDeckBody(props: {
  readonly view: () => AuditionView;
  readonly controls: SoundAuditionHostControls;
  readonly deck: ReturnType<typeof useDeckController>;
}): JSX.Element {
  return (
    <>
      <Show when={props.view() === 'console' || props.view() === 'journeys'}>
        <MixAndCurveSection
          theme={props.controls.theme}
          onThemeChange={props.controls.setTheme}
          reducedMotion={props.controls.reducedMotion}
          onReducedMotionChange={props.controls.setReducedMotion}
          speechActive={props.deck.speechActive}
          onSpeechChange={props.deck.setSpeech}
          onTriggerEvent={props.deck.triggerEvent}
        />
      </Show>
      <Show when={props.view() === 'console'}>
        <TierLadderSection
          theme={props.controls.theme}
          onTriggerEvent={props.deck.triggerEvent}
          onPlaySequence={props.deck.playSequence}
        />
      </Show>
      <Show when={props.view() === 'pairs'}>
        <PairedComparisonsSection
          theme={props.controls.theme}
          onTriggerEvent={props.deck.triggerEvent}
          onPlaySequence={props.deck.playSequence}
        />
      </Show>
      <Show when={props.view() === 'components'}>
        <LiveComponentsSection />
      </Show>
      <Show when={props.view() === 'catalog'}>
        <CompleteCatalogSection
          theme={props.controls.theme}
          onTriggerEvent={props.deck.triggerEvent}
          onPlayVariant={props.deck.triggerVariant}
        />
      </Show>
      <Show when={props.view() === 'journeys'}>
        <JourneysSection
          triggerEvent={props.deck.triggerEvent}
          playSequence={props.deck.playSequence}
          onStreak={props.deck.runStreak}
          onBurst={props.deck.onBurst}
          onEchoCheck={props.deck.onEchoCheck}
          ambiencePlaying={props.deck.ambiencePlaying}
          onToggleAmbience={props.deck.toggleAmbience}
        />
      </Show>
    </>
  );
}

export function AuditionDeck(props: {
  readonly controls: SoundAuditionHostControls;
  readonly view?: AuditionView | undefined;
}): JSX.Element {
  const deck = useDeckController();
  const view = (): AuditionView => props.view ?? 'console';
  const header = () => VIEW_HEADER[view()];
  return (
    <div class="box gap-4 min-w-0" data-testid="sound-audition-deck">
      <div class="box gap-1 px-1">
        <H1 size="title">{header().title}</H1>
        <H2 size="label" tone="secondary">
          {header().subtitle}
        </H2>
      </div>
      <AuditionDeckBody view={view} controls={props.controls} deck={deck} />
      <DecisionTraceSection entries={deck.trace} onClear={deck.clearTrace} />
    </div>
  );
}
