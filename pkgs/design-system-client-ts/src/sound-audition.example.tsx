import { useOptionalSoundEngine } from '@pkgs/sounds-client-ts/solid';
import { semanticSpecFor } from '@pkgs/sounds-shared-ts/semantic-sound';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import {
  type FeedbackEventId,
  type SoundId,
  sounds,
} from '@pkgs/sounds-shared-ts/sounds.generated';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { SegmentedControl } from '@pkgs/ui-root-client-ts/segmented-control';
import { Switch } from '@pkgs/ui-root-client-ts/switch';
import type { JSX } from '@solidjs/web';
import {
  createSignal,
  For,
  Match,
  onCleanup,
  Switch as SolidSwitch,
} from 'solid-js';
import type { SoundAuditionControls } from './sound-audition';
import { CompleteCatalogSection } from './sound-audition-catalog.example';
import { LiveComponentsSection } from './sound-audition-playground.example';
import {
  DecisionTraceSection,
  formatDecisionDetail,
  MixAndCurveSection,
  PairedComparisonsSection,
  type PlaySequenceFn,
  TierLadderSection,
  type TraceEntry,
  type TriggerEventFn,
} from './sound-audition-sections.example';

export type AuditionTab =
  | 'overview'
  | 'pairs'
  | 'components'
  | 'catalog'
  | 'journeys';

function isAuditionTab(value: string): value is AuditionTab {
  return (
    value === 'overview' ||
    value === 'pairs' ||
    value === 'components' ||
    value === 'catalog' ||
    value === 'journeys'
  );
}

const SILENT_BASELINE_EVENTS: readonly FeedbackEventId[] = [
  'ui.tab',
  'ui.modal-open',
  'ui.cancel',
  'ui.validation-success',
  'game.clock-tick',
  'game.steer',
];

const CHESS_ARC_EVENTS: readonly FeedbackEventId[] = [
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
  'game.hit',
  'game.sunk',
  'game.win',
];

const CARDS_ARC_EVENTS: readonly FeedbackEventId[] = [
  'game.card-deal',
  'game.card-play',
  'game.trick-taken',
  'game.hearts-broken',
  'game.shoot-the-moon',
];

function ArcButtonsRow(props: {
  readonly playSequence: PlaySequenceFn;
  readonly onPuzzleStreak: () => void;
}): JSX.Element {
  return (
    <MenuRow
      title="Game arcs (timed sequences)"
      caption="Hear full match escalations with real spacing between beats"
      trailing={
        <div class="flex flex-wrap gap-1">
          <Button
            cue="none"
            size="sm"
            intent="primary"
            title="Chess arc"
            onClick={() => props.playSequence(CHESS_ARC_EVENTS, 560, 'chess')}
          />
          <Button
            cue="none"
            size="sm"
            intent="primary"
            title="Battleship arc"
            onClick={() =>
              props.playSequence(BATTLESHIP_ARC_EVENTS, 520, 'naval')
            }
          />
          <Button
            cue="none"
            size="sm"
            intent="primary"
            title="Cards arc"
            onClick={() => props.playSequence(CARDS_ARC_EVENTS, 520, 'cards')}
          />
          <Button
            cue="none"
            size="sm"
            intent="primary"
            title="8-step puzzle streak"
            onClick={props.onPuzzleStreak}
          />
        </div>
      }
    />
  );
}

function StressAndSilentRows(props: {
  readonly triggerEvent: TriggerEventFn;
  readonly onBurst: () => void;
  readonly onEchoCheck: () => void;
}): JSX.Element {
  return (
    <>
      <MenuRow
        title="Polyphony & dedup checks"
        caption="Rapid 5x moves (variant non-repeat + cooldown) and offline optimistic echo deduplication"
        trailing={
          <div class="flex flex-wrap gap-1">
            <Button
              cue="none"
              size="sm"
              title="5x Rapid moves"
              onClick={props.onBurst}
            />
            <Button
              cue="none"
              size="sm"
              title="Offline echo check"
              onClick={props.onEchoCheck}
            />
          </div>
        }
      />
      <MenuRow
        title="Silent baseline verification"
        caption="Intentional silent-tier cues must report silent-event"
        trailing={
          <div class="flex flex-wrap gap-1">
            <For each={SILENT_BASELINE_EVENTS}>
              {(event) => (
                <Button
                  cue="none"
                  size="sm"
                  title={event}
                  onClick={() => props.triggerEvent(event)}
                />
              )}
            </For>
          </div>
        }
      />
    </>
  );
}

function JourneysSection(props: {
  readonly triggerEvent: TriggerEventFn;
  readonly playSequence: PlaySequenceFn;
  readonly onBurst: () => void;
  readonly onPuzzleStreak: () => void;
  readonly onEchoCheck: () => void;
  readonly ambiencePlaying: () => boolean;
  readonly onAmbienceToggle: (on: boolean) => void;
}): JSX.Element {
  return (
    <MenuSection
      title="Choreographed Game Journeys, Ambience & Stress Checks"
      description="Timed multi-beat game arcs, 8-step pentatonic puzzle ladder, ocean loop with ducking, echo dedup, and silent baseline."
    >
      <ArcButtonsRow
        playSequence={props.playSequence}
        onPuzzleStreak={props.onPuzzleStreak}
      />
      <MenuRow
        title="Ocean ambience loop"
        caption="Looping ocean soundscape (-28 dB) — toggle Companion speech above to verify 25% ducking"
        trailing={
          <Switch
            value={props.ambiencePlaying()}
            onValueChange={props.onAmbienceToggle}
            aria-label="Ocean ambience loop"
          />
        }
      />
      <StressAndSilentRows
        triggerEvent={props.triggerEvent}
        onBurst={props.onBurst}
        onEchoCheck={props.onEchoCheck}
      />
    </MenuSection>
  );
}

function createDeckScheduler(
  getControls: () => SoundAuditionControls | undefined
) {
  const cancels: (() => void)[] = [];
  const clear = (): void => {
    for (const cancel of cancels.splice(0)) cancel();
  };
  const schedule = (fn: () => void, delayMs: number): void => {
    const controls = getControls();
    if (controls === undefined || delayMs <= 0) {
      fn();
      return;
    }
    cancels.push(controls.schedule(fn, delayMs));
  };
  return { clear, schedule };
}

function schedulePuzzleStreak(
  triggerEvent: TriggerEventFn,
  scheduler: ReturnType<typeof createDeckScheduler>
): void {
  scheduler.clear();
  for (let step = 1; step <= 8; step += 1) {
    scheduler.schedule(
      () =>
        triggerEvent('game.puzzle-correct', {
          variantSlot: step,
          label: `streak.step#${String(step)}`,
        }),
      (step - 1) * 320
    );
  }
  scheduler.schedule(
    () => triggerEvent('game.puzzle-solved', { label: 'streak.solved' }),
    8 * 320 + 120
  );
}

function createJourneyRunners(args: {
  readonly triggerEvent: TriggerEventFn;
  readonly scheduler: ReturnType<typeof createDeckScheduler>;
  readonly nextSeq: () => number;
}) {
  const playSequence: PlaySequenceFn = (events, gapMs, prefix) => {
    args.scheduler.clear();
    events.forEach((event, index) => {
      args.scheduler.schedule(
        () => args.triggerEvent(event, { label: `${prefix}:${event}` }),
        index * gapMs
      );
    });
  };
  const onBurst = (): void => {
    args.scheduler.clear();
    for (let i = 0; i < 5; i += 1) {
      args.scheduler.schedule(
        () =>
          args.triggerEvent('game.move', {
            label: `burst.move#${String(i + 1)}`,
          }),
        i * 110
      );
    }
  };
  const onEchoCheck = (): void => {
    const id = `offline-move-${String(args.nextSeq())}`;
    args.triggerEvent('game.capture', { actionId: id, label: 'offline.local' });
    args.triggerEvent('game.capture', {
      actionId: id,
      label: 'reconnect.echo1',
    });
    args.triggerEvent('game.capture', {
      actionId: id,
      label: 'reconnect.echo2',
    });
    args.scheduler.schedule(
      () =>
        args.triggerEvent('game.move', {
          actionId: `${id}-next`,
          label: 'next.genuine.move',
        }),
      260
    );
  };
  return {
    playSequence,
    onBurst,
    onPuzzleStreak: () =>
      schedulePuzzleStreak(args.triggerEvent, args.scheduler),
    onEchoCheck,
  };
}

function DeckHeaderSection(props: {
  readonly tab: () => AuditionTab;
  readonly onTab: (next: AuditionTab) => void;
}): JSX.Element {
  return (
    <MenuSection
      title="Semantic Sound Design System"
      description="Unified 7-tier loudness hierarchy, perceptual quadratic volume scaling, isolated UI/Gameplay/Ambience buses, and directional audio vocabulary."
    >
      <MenuRow
        title="Review view"
        caption="Switch between architecture overview, paired contrasts, live UI components, full 127-event catalog, and game journeys."
        trailing={
          <SegmentedControl
            aria-label="Sound design system view"
            selected={props.tab()}
            onSelect={(next) => {
              if (isAuditionTab(next)) props.onTab(next);
            }}
            segments={[
              { key: 'overview', label: 'Overview & Tiers' },
              { key: 'pairs', label: 'Pairs' },
              { key: 'components', label: 'Live UI' },
              { key: 'catalog', label: 'Catalog (127)' },
              { key: 'journeys', label: 'Journeys' },
            ]}
          />
        }
      />
    </MenuSection>
  );
}

function useDeckTriggers(
  engine: ReturnType<typeof useOptionalSoundEngine>,
  appendTrace: (entry: Omit<TraceEntry, 'id'>) => void
) {
  const triggerEvent: TriggerEventFn = (event, options) => {
    const decision = engine?.().playEvent(event, {
      actionId: options?.actionId,
      variantSlot: options?.variantSlot,
    });
    if (decision === undefined) return;
    const spec = semanticSpecFor(event);
    appendTrace({
      label: options?.label ?? event,
      tier: spec.tier,
      bus: spec.bus,
      outcome: decision.outcome,
      reason: decision.reason,
      detail: formatDecisionDetail(decision),
    });
  };
  const triggerVariant = (id: SoundId, slot: number): void => {
    const family = sounds.get(id);
    engine?.().play(id, { variantSlot: slot });
    appendTrace({
      label: `${id}/${String(slot)}`,
      tier: family.preset,
      bus: family.bus,
      outcome: 'play',
      reason: 'audition-take',
      detail: `familyGain=${String(family.gain)}`,
    });
  };
  return { triggerEvent, triggerVariant };
}

function useDeckController(
  getControls: () => SoundAuditionControls | undefined
) {
  const engine = useOptionalSoundEngine();
  const [speechActive, setSpeechActive] = createSignal(false);
  const [ambiencePlaying, setAmbiencePlaying] = createSignal(false);
  const [trace, setTrace] = createSignal<readonly TraceEntry[]>([]);
  let seq = 0;
  let stopAmbience: (() => void) | null = null;
  const scheduler = createDeckScheduler(getControls);
  onCleanup(() => {
    scheduler.clear();
    stopAmbience?.();
    stopAmbience = null;
  });
  const appendTrace = (entry: Omit<TraceEntry, 'id'>): void => {
    seq += 1;
    setTrace((prev) => [{ ...entry, id: seq }, ...prev].slice(0, 16));
  };
  const { triggerEvent, triggerVariant } = useDeckTriggers(engine, appendTrace);
  const onAmbienceToggle = (on: boolean): void => {
    setAmbiencePlaying(on);
    stopAmbience?.();
    stopAmbience = on
      ? (engine?.().startAmbience('ambience.battleship-ocean') ?? null)
      : null;
    appendTrace({
      label: 'ambience.battleship-ocean',
      tier: 'whisper',
      bus: 'ambience',
      outcome: on ? 'play' : 'skip',
      reason: on ? 'ambience-started' : 'ambience-stopped',
      detail: on ? 'looping ocean waves' : 'stopped',
    });
  };
  const runners = createJourneyRunners({
    triggerEvent,
    scheduler,
    nextSeq: () => seq + 1,
  });
  return {
    speechActive,
    onSpeechChange: (on: boolean) => {
      setSpeechActive(on);
      engine?.().setSpeechActive(on);
    },
    ambiencePlaying,
    onAmbienceToggle,
    trace,
    clearTrace: () => setTrace([]),
    triggerEvent,
    triggerVariant,
    ...runners,
  };
}

function DeckTabBody(props: {
  readonly tab: () => AuditionTab;
  readonly theme: () => SoundThemeId;
  readonly deck: ReturnType<typeof useDeckController>;
}): JSX.Element {
  return (
    <SolidSwitch>
      <Match when={props.tab() === 'overview'}>
        <TierLadderSection
          theme={props.theme}
          triggerEvent={props.deck.triggerEvent}
          playSequence={props.deck.playSequence}
        />
      </Match>
      <Match when={props.tab() === 'pairs'}>
        <PairedComparisonsSection
          theme={props.theme}
          triggerEvent={props.deck.triggerEvent}
          playSequence={props.deck.playSequence}
        />
      </Match>
      <Match when={props.tab() === 'components'}>
        <LiveComponentsSection />
      </Match>
      <Match when={props.tab() === 'catalog'}>
        <CompleteCatalogSection
          theme={props.theme}
          triggerEvent={props.deck.triggerEvent}
          onPlayVariant={props.deck.triggerVariant}
        />
      </Match>
      <Match when={props.tab() === 'journeys'}>
        <JourneysSection
          triggerEvent={props.deck.triggerEvent}
          playSequence={props.deck.playSequence}
          onBurst={props.deck.onBurst}
          onPuzzleStreak={props.deck.onPuzzleStreak}
          onEchoCheck={props.deck.onEchoCheck}
          ambiencePlaying={props.deck.ambiencePlaying}
          onAmbienceToggle={props.deck.onAmbienceToggle}
        />
      </Match>
    </SolidSwitch>
  );
}

export function AuditionDeck(props: {
  readonly theme: () => SoundThemeId;
  readonly onThemeChange: (next: SoundThemeId) => void;
  readonly controls?: SoundAuditionControls | undefined;
  readonly initialTab?: AuditionTab | undefined;
}): JSX.Element {
  const [tab, setTab] = createSignal<AuditionTab>(
    props.initialTab ?? 'overview'
  );
  const deck = useDeckController(() => props.controls);
  return (
    <div class="box gap-4 p-4" data-testid="sound-audition-deck">
      <DeckHeaderSection tab={tab} onTab={setTab} />
      <MixAndCurveSection
        theme={props.theme}
        onThemeChange={props.onThemeChange}
        speechActive={deck.speechActive}
        onSpeechChange={deck.onSpeechChange}
        reducedMotion={() => props.controls?.reducedMotion() ?? false}
        onReducedMotionChange={(on) => props.controls?.changeReducedMotion(on)}
        isLiveBrowser={props.controls?.isLiveBrowser ?? false}
        triggerEvent={deck.triggerEvent}
      />
      <DeckTabBody tab={tab} theme={props.theme} deck={deck} />
      <DecisionTraceSection entries={deck.trace} onClear={deck.clearTrace} />
    </div>
  );
}
