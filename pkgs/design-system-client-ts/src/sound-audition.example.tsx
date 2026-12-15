import { useOptionalSoundEngine } from '@pkgs/sounds-client-ts/solid';
import type { FeedbackDecision } from '@pkgs/sounds-shared-ts/feedback-decision';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import {
  type FeedbackEventId,
  type SoundId,
  sounds,
} from '@pkgs/sounds-shared-ts/sounds.generated';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { Switch } from '@pkgs/ui-root-client-ts/switch';
import { P } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { createSignal, For } from 'solid-js';
import { DesignSystemProvider } from './design-system-provider';
import { SoundPreferenceRows } from './sound-controls';

type TraceEntry = {
  readonly id: number;
  readonly label: string;
  readonly outcome: 'play' | 'skip';
  readonly reason: string;
  readonly detail: string;
};

type TriggerEventFn = (
  event: FeedbackEventId,
  options?: { readonly actionId?: string; readonly label?: string }
) => void;

const SILENT_BASELINE_EVENTS: readonly FeedbackEventId[] = [
  'ui.connection-lost',
  'ui.connection-restored',
  'ui.tab',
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

function formatDecisionDetail(decision: FeedbackDecision): string {
  const command = decision.commands[0];
  if (command === undefined) {
    return decision.soundId === undefined
      ? 'silent'
      : `${decision.soundId} (${decision.reason})`;
  }
  const duckLabel = command.ducked ? ' ducked' : '';
  return `${command.soundId}#${String(command.variantSlot)} vol=${String(command.volume)}${duckLabel}`;
}

function MixSection(props: {
  readonly theme: () => SoundThemeId;
  readonly onThemeChange: (next: SoundThemeId) => void;
  readonly speechActive: () => boolean;
  readonly onSpeechChange: (on: boolean) => void;
}): JSX.Element {
  return (
    <MenuSection
      title="Mix and context"
      description="Switch theme, Companion speech ducking, and bus toggles"
    >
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
        caption="Reduces gameplay effects to 35% and ambience to 25%"
        trailing={
          <Switch
            value={props.speechActive()}
            onValueChange={props.onSpeechChange}
            aria-label="Companion speech active"
            dataSet={{ testid: 'audition-speech-switch' }}
          />
        }
      />
      <SoundPreferenceRows />
    </MenuSection>
  );
}

function MatchedAbRow(props: {
  readonly triggerEvent: TriggerEventFn;
}): JSX.Element {
  const [abMode, setAbMode] = createSignal<'a' | 'b'>('a');
  return (
    <MenuRow
      title="Matched-volume A/B"
      caption={`Compare ${abMode() === 'a' ? 'A: move' : 'B: capture'}`}
      trailing={
        <div>
          <Button
            cue="none"
            size="sm"
            title="Play A (Move)"
            onClick={() => {
              setAbMode('a');
              props.triggerEvent('game.move', { label: 'ab.A:move' });
            }}
          />
          <Button
            cue="none"
            size="sm"
            title="Play B (Capture)"
            onClick={() => {
              setAbMode('b');
              props.triggerEvent('game.capture', { label: 'ab.B:capture' });
            }}
          />
        </div>
      }
    />
  );
}

function StressJourneyRow(props: {
  readonly onBurst: () => void;
  readonly onChessArc: () => void;
  readonly onNavalArc: () => void;
  readonly onEchoCheck: () => void;
}): JSX.Element {
  return (
    <MenuRow
      title="Stress and journey checks"
      caption="Rapid 5x moves, Chess arc, Battleship arc, and offline echo dedup"
      trailing={
        <div>
          <Button
            cue="none"
            size="sm"
            title="5x Rapid moves"
            onClick={props.onBurst}
          />
          <Button
            cue="none"
            size="sm"
            title="Chess arc"
            onClick={props.onChessArc}
          />
          <Button
            cue="none"
            size="sm"
            title="Battleship arc"
            onClick={props.onNavalArc}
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
  );
}

function ScenariosSection(props: {
  readonly triggerEvent: TriggerEventFn;
  readonly onBurst: () => void;
  readonly onChessArc: () => void;
  readonly onNavalArc: () => void;
  readonly onEchoCheck: () => void;
}): JSX.Element {
  return (
    <MenuSection
      title="Scenarios and A/B checks"
      description="Matched-volume A/B, repeated bursts, match arcs, echo dedup, and silent baseline"
    >
      <MatchedAbRow triggerEvent={props.triggerEvent} />
      <StressJourneyRow
        onBurst={props.onBurst}
        onChessArc={props.onChessArc}
        onNavalArc={props.onNavalArc}
        onEchoCheck={props.onEchoCheck}
      />
      <MenuRow
        title="Silent baseline"
        caption="Intentional null cues must report silent-event"
        trailing={
          <div>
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
    </MenuSection>
  );
}

function CatalogSection(props: {
  readonly onPlayVariant: (id: SoundId, slot: number) => void;
}): JSX.Element {
  return (
    <MenuSection
      title="Catalog families and takes"
      description={`${String(sounds.ids.length)} families generated from sounds.yaml`}
    >
      <For each={sounds.ids}>
        {(id) => {
          const family = sounds.get(id);
          return (
            <MenuRow
              title={id}
              caption={`${family.preset} · ${family.bus} · ${String(family.variants.length)} take(s)`}
              trailing={
                <div>
                  <For each={family.variants}>
                    {(variant) => (
                      <Button
                        cue="none"
                        size="sm"
                        title={`#${String(variant.slot)}`}
                        onClick={() => props.onPlayVariant(id, variant.slot)}
                      />
                    )}
                  </For>
                </div>
              }
            />
          );
        }}
      </For>
    </MenuSection>
  );
}

function DecisionTraceSection(props: {
  readonly entries: () => readonly TraceEntry[];
}): JSX.Element {
  return (
    <MenuSection
      title="Decision trace"
      description="Explains why each occurrence played or stayed silent"
    >
      <div data-testid="audition-trace">
        <For each={props.entries()}>
          {(item) => (
            <P>
              {`${item.outcome.toUpperCase()} [${item.reason}] ${item.label} -> ${item.detail}`}
            </P>
          )}
        </For>
      </div>
    </MenuSection>
  );
}

function createScenarioRunners(
  triggerEvent: TriggerEventFn,
  nextId: () => number
) {
  const runArc = (name: string, events: readonly FeedbackEventId[]): void => {
    for (const event of events) {
      triggerEvent(event, { label: `${name}:${event}` });
    }
  };
  return {
    onBurst: () => {
      for (let i = 0; i < 5; i += 1) {
        triggerEvent('game.move', { label: `burst.move#${String(i + 1)}` });
      }
    },
    onChessArc: () => runArc('chess', CHESS_ARC_EVENTS),
    onNavalArc: () => runArc('naval', BATTLESHIP_ARC_EVENTS),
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

function AuditionDeck(props: {
  readonly theme: () => SoundThemeId;
  readonly onThemeChange: (next: SoundThemeId) => void;
}): JSX.Element {
  const engine = useOptionalSoundEngine();
  const [speechActive, setSpeechActive] = createSignal(false);
  const [trace, setTrace] = createSignal<readonly TraceEntry[]>([]);
  let seq = 0;
  const appendTrace = (entry: Omit<TraceEntry, 'id'>): void => {
    seq += 1;
    setTrace((prev) => [{ ...entry, id: seq }, ...prev].slice(0, 14));
  };
  const triggerEvent: TriggerEventFn = (event, options) => {
    const decision = engine?.().playEvent(event, {
      actionId: options?.actionId,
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
      detail: `gain=${String(sounds.get(id).gain)}`,
    });
  };
  const runners = createScenarioRunners(triggerEvent, () => seq + 1);
  return (
    <div data-testid="sound-audition-deck">
      <MixSection
        theme={props.theme}
        onThemeChange={props.onThemeChange}
        speechActive={speechActive}
        onSpeechChange={(on) => {
          setSpeechActive(on);
          engine?.().setSpeechActive(on);
        }}
      />
      <ScenariosSection triggerEvent={triggerEvent} {...runners} />
      <DecisionTraceSection entries={trace} />
      <CatalogSection onPlayVariant={triggerVariant} />
    </div>
  );
}

export function SoundAuditionExample(): JSX.Element {
  const [theme, setTheme] = createSignal<SoundThemeId>('dark');
  return (
    <DesignSystemProvider
      colorScheme={theme()}
      fixedLayout={{ width: 960, height: 720 }}
    >
      <AuditionDeck theme={theme} onThemeChange={setTheme} />
    </DesignSystemProvider>
  );
}
