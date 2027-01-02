import { t } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { PairedPanels } from '@platform/ui-client/paired-panels';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Progress } from '@platform/ui-semantic-client/semantic-session';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import {
  BattleshipFleetRoster,
  type FleetRosterShip,
} from '@product/game-board-ui-client/battleship-fleet-roster';
import {
  BattleshipConfirmationSlot,
  BattleshipWholeBoard,
} from '@product/game-board-ui-client/battleship-target-layout';
import { BoardRefusal } from '@product/game-ui-client/game-board-stage';
import { useGameBoardPreview } from '@product/game-ui-client/game-board-stage/board-presentation';
import { GameActions } from '@product/game-ui-client/game-section';
import type { JSX } from '@solidjs/web';
import { createSignal, createUniqueId, Show, untrack } from 'solid-js';
import './replay.css';
import './salvo.css';
import './spectator.css';
import type { Vessel } from './waters';
import { type Water, Waters, WatersKey } from './waters';

export type { FleetRosterShip } from '@product/game-board-ui-client/battleship-fleet-roster';

import { TargetWaters } from './target';
import { type Aids, roundInstruction } from './waters';

export type BoardView = 'own' | 'target';

type PanelFocus = 'active' | 'resting' | undefined;

function BoardPanel(props: {
  preferences: Aids;
  label: string;
  testId: string;
  ownsFleet: boolean;
  cells: readonly Water[];
  ships: readonly Vessel[];
  activeCell?: string | null | undefined;
  roster?: JSX.Element;
  legend: JSX.Element;
  heading: string | null;
  finished: boolean;
  reserveConfirmation: boolean;
  focus?: PanelFocus;
}): JSX.Element {
  return (
    <Section purpose="board">
      <BattleshipWholeBoard finished={props.finished} focus={props.focus}>
        <Supplement purpose="description">
          {props.heading}
          {props.legend}
        </Supplement>
        <Waters
          activity="defend"
          label={props.label}
          testId={props.testId}
          ownsFleet={props.ownsFleet}
          activeCell={props.activeCell}
          preferences={props.preferences}
          vessels={props.ships}
          cells={props.cells}
        />
        {props.roster}
        <Show when={props.reserveConfirmation}>
          <BattleshipConfirmationSlot>{null}</BattleshipConfirmationSlot>
        </Show>
      </BattleshipWholeBoard>
    </Section>
  );
}

function outcomes(ships: boolean) {
  return {
    ship: ships ? t`Ship` : undefined,
    miss: t`Miss`,
    hit: t`Hit`,
    sunk: t`Sunk`,
  };
}

type LockOnStage = 'firing' | 'lock-on' | 'hint' | 'queued' | 'queue-hint';

type LockOnStatusProps = {
  locked: string | null;
  /** Fraction of the lock-on still left to cancel in, 1 down to 0. */
  remaining: number;
  firing: string | null;
  /** The rival is taking their turn: a tap queues the next shot. */
  queueing: boolean;
  queued: string | null;
  testId: string;
};

function lockOnStage(status: LockOnStatusProps): LockOnStage {
  if (status.firing !== null) return 'firing';
  if (status.locked !== null) return 'lock-on';
  if (status.queued !== null) return 'queued';
  return status.queueing ? 'queue-hint' : 'hint';
}

function lockOnText(status: LockOnStatusProps): string {
  const { firing, locked, queued } = status;
  if (firing !== null) return t`Firing at ${firing.toUpperCase()}…`;
  if (locked !== null)
    return t`Locking on ${locked.toUpperCase()}. Tap it again to cancel.`;
  if (queued !== null)
    return t`${queued.toUpperCase()} is queued for your turn. Tap it again to cancel.`;
  return status.queueing
    ? t`Tap a cell to queue your next shot`
    : t`Tap a cell to fire`;
}

const QUIET_STAGES = new Set<LockOnStage>(['hint', 'queue-hint']);

function LockOnStatus(props: LockOnStatusProps): JSX.Element {
  const stage = () => lockOnStage(props);
  return (
    <Section purpose="round" testId={`${props.testId}-confirmation`}>
      <Show
        when={!QUIET_STAGES.has(stage())}
        fallback={
          <Supplement
            purpose="announcement"
            testId={`${props.testId}-${stage()}`}
          >
            {lockOnText(props)}
          </Supplement>
        }
      >
        <Narrative
          purpose="guidance"
          update="event"
          testId={`${props.testId}-${stage()}`}
          liveValue
        >
          {lockOnText(props)}
        </Narrative>
      </Show>
      <Show when={stage() === 'lock-on'}>
        <Progress
          scope="deadline"
          name={t`Time left to cancel`}
          fraction={props.remaining}
          dataSet={{ testid: `${props.testId}-lock-on-countdown` }}
        />
      </Show>
    </Section>
  );
}

function OwnBoardPanel(props: {
  preferences: Aids;
  label: string;
  testId: string;
  cells: readonly Water[];
  ships: readonly Vessel[];
  roster: readonly FleetRosterShip[];
  hasOwnFleet: boolean;
  activeCell?: string | null | undefined;
  finished: boolean;
  focus?: PanelFocus;
}): JSX.Element {
  return (
    <BoardPanel
      preferences={props.preferences}
      label={props.label}
      testId={props.testId}
      ownsFleet={props.hasOwnFleet}
      activeCell={props.activeCell}
      cells={props.cells}
      ships={props.ships}
      heading={props.hasOwnFleet ? null : t`Shots so far`}
      finished={props.finished}
      reserveConfirmation={props.hasOwnFleet}
      focus={props.focus}
      legend={
        <WatersKey
          label={t`Key`}
          outcomes={outcomes(props.hasOwnFleet)}
          testId={`${props.testId}-own-key`}
        />
      }
      roster={
        <BattleshipFleetRoster
          label={t`Your fleet status`}
          summary={fleetSummaryLabel(props.roster)}
          ships={props.roster}
          testId={`${props.testId}-own-roster`}
        />
      }
    />
  );
}

function TargetBoardPanel(props: {
  preferences: Aids;
  label: string;
  testId: string;
  cells: readonly Water[];
  ships: readonly Vessel[];
  roster: readonly FleetRosterShip[];
  activeTarget: string | null;
  cancelAim?: (() => void) | undefined;
  onAim: (cell: string) => void;
  onAimPreview?: ((cell: string | null) => void) | undefined;
  inspect: boolean;
  finished: boolean;
  reserveConfirmation?: boolean | undefined;
  quietConfirmation: boolean;
  confirmation: () => JSX.Element;
  focus?: PanelFocus;
}): JSX.Element {
  return (
    <TargetWaters
      preferences={props.preferences}
      label={props.label}
      testId={props.testId}
      cells={props.cells}
      ships={props.ships}
      activeCell={props.activeTarget}
      roster={
        <BattleshipFleetRoster
          label={t`Enemy fleet status`}
          summary={fleetSummaryLabel(props.roster)}
          ships={props.roster}
          testId={`${props.testId}-target-roster`}
        />
      }
      cancelAim={props.cancelAim}
      onAim={props.onAim}
      onPreview={props.onAimPreview}
      inspect={props.inspect}
      finished={props.finished}
      legend={
        <WatersKey
          label={t`Key`}
          outcomes={outcomes(false)}
          testId={`${props.testId}-target-key`}
        />
      }
      confirmation={props.confirmation}
      reserveConfirmation={props.reserveConfirmation}
      quietConfirmation={props.quietConfirmation}
      focus={props.focus}
    />
  );
}

export type SalvoState = {
  readonly needed: number;
  readonly staged: readonly string[];
  readonly firing: boolean;
  readonly full: boolean;
  readonly fire: () => void;
  readonly clear: () => void;
};

function salvoStatus(salvo: SalvoState): JSX.Element {
  const { needed, staged, firing } = salvo;
  const count = staged.length;
  if (count === 0)
    return t`Salvo: select ${needed} targets (one per ship afloat).`;
  const targets = staged.join(', ').toUpperCase();
  if (firing) return t`Firing ${needed}-shot salvo… ${targets}`;
  return (
    <>
      <Supplement purpose="description">
        {t`${count} of ${needed} targets armed.`}{' '}
      </Supplement>
      {count === needed
        ? t`Ready to fire. ${targets}`
        : t`Select ${needed - count} more. ${targets}`}
    </>
  );
}

function SalvoControls(props: {
  readonly salvo: SalvoState;
  readonly testId: string;
}): JSX.Element {
  const statusId = createUniqueId();
  const ready = () =>
    props.salvo.staged.length === props.salvo.needed && !props.salvo.firing;
  const hasTargets = () => props.salvo.staged.length > 0 && !props.salvo.firing;
  return (
    <Section purpose="round" testId={`${props.testId}-salvo-controls`}>
      <Show when={props.salvo.full}>
        <BoardRefusal
          reason={t`All ${props.salvo.needed} targets are armed. Tap one to free it first.`}
          dataSet={{ testid: `${props.testId}-salvo-refusal` }}
        />
      </Show>
      <Narrative
        purpose="guidance"
        update="event"
        id={statusId}
        testId={`${props.testId}-salvo-status`}
        dataSet={{ 'battleship-rounds': 'salvo' }}
        liveValue
      >
        {salvoStatus(props.salvo)}
      </Narrative>
      <GameActions sizing="content">
        <Action
          purpose="primary"
          label={t`Fire salvo (${props.salvo.staged.length}/${props.salvo.needed})`}
          describedBy={statusId}
          disabled={!ready()}
          run={props.salvo.fire}
          dataSet={{ testid: `${props.testId}-salvo-fire` }}
        />
        <Action
          purpose="alternative"
          label={t`Clear targets`}
          describedBy={statusId}
          disabled={!hasTargets()}
          run={props.salvo.clear}
          dataSet={{ testid: `${props.testId}-salvo-clear` }}
        />
      </GameActions>
    </Section>
  );
}

type PanelProps = {
  review?: JSX.Element;
  guide?: JSX.Element;
  density?: ((showTarget: () => void) => JSX.Element) | undefined;
  testId: string;
  labels: Record<BoardView, string> & { views?: Record<BoardView, string> };
  preferences: Aids;
  interactive: boolean;
  won: boolean;
  anchor: string | null;
  patterns:
    | readonly { id: 'row' | 'column' | 'pulse'; name: string }[]
    | undefined;
  salvo?: SalvoState | undefined;
  locked: string | null;
  queued: string | null;
  remaining: number;
  firing: string | null;
  queueing: boolean;
  own: readonly Water[];
  ownShips: readonly Vessel[];
  ownRoster: readonly FleetRosterShip[];
  target: readonly Water[];
  targetShips: readonly Vessel[];
  targetRoster: readonly FleetRosterShip[];
  opponentTarget?: string | null | undefined;
  activeTarget: string | null;
  cancelAim?: (() => void) | undefined;
  cancelLock?: (() => void) | undefined;
  onAim: (cell: string) => void;
  onAimPreview?: ((cell: string | null) => void) | undefined;
  ships: boolean;
  seated: boolean;
  finished: boolean;
  view?: BoardView | undefined;
  onSelectView?: ((view: BoardView) => void) | undefined;
  liveFocus?: boolean | undefined;
};
function panelFocus(
  liveFocus: boolean | undefined,
  current: BoardView,
  panel: BoardView
): PanelFocus {
  if (liveFocus !== true) return undefined;
  return current === panel ? 'active' : 'resting';
}
function RivalWaters(args: {
  battle: PanelProps;
  view: () => BoardView;
}): JSX.Element {
  const props = untrack(() => args.battle);
  const inspect = () =>
    !props.interactive && !props.queueing && props.firing === null;
  const confirming = () =>
    !inspect() && (args.view() === 'target' || props.queued !== null);
  return (
    <>
      <TargetBoardPanel
        preferences={props.preferences}
        label={props.labels.target}
        testId={props.testId}
        cells={props.target}
        ships={props.targetShips}
        roster={props.targetRoster}
        activeTarget={props.activeTarget}
        cancelAim={props.cancelAim}
        onAim={props.onAim}
        onAimPreview={props.onAimPreview}
        inspect={inspect()}
        finished={props.finished}
        reserveConfirmation={props.seated}
        quietConfirmation={QUIET_STAGES.has(lockOnStage(props))}
        focus={panelFocus(props.liveFocus, args.view(), 'target')}
        confirmation={() => (
          <Show when={confirming()}>
            <LockOnStatus
              locked={props.locked}
              remaining={props.remaining}
              firing={props.firing}
              queueing={props.queueing}
              queued={props.queued}
              testId={props.testId}
            />
          </Show>
        )}
      />
      <Show when={props.interactive && !props.finished && props.salvo}>
        {(salvo) => <SalvoControls salvo={salvo()} testId={props.testId} />}
      </Show>
    </>
  );
}
function EncounterActions(args: {
  battle: PanelProps;
  view: () => BoardView;
  showTarget: () => void;
}): JSX.Element {
  const props = untrack(() => args.battle);
  return (
    <GameActions sizing="content" reserve={props.seated}>
      <Show when={!props.finished}>{props.density?.(args.showTarget)}</Show>
      <Show when={!props.finished && args.view() === 'target'}>
        {props.guide}
      </Show>
      {props.review}
    </GameActions>
  );
}
export function FleetEncounter(props: PanelProps): JSX.Element {
  const { view, setView } = createView(props);
  const observing = () => !props.seated && !props.finished;
  const aiming = () => props.seated && !props.finished && view() === 'target';
  return (
    <Section
      purpose="sequence"
      testId={props.testId}
      dataSet={observing() ? { kind: 'battleship-spectator' } : undefined}
    >
      <Show when={aiming() && props.patterns}>
        {(choices) => (
          <RoundHint
            choices={choices()}
            testId={props.testId}
            anchor={props.anchor}
          />
        )}
      </Show>
      <Show when={props.finished ? 'finished' : 'active'} keyed>
        {(_phase) => (
          <PairedPanels
            label={t`Boards`}
            testId={`${props.testId}-view`}
            keys={['own', 'target']}
            labels={props.labels.views ?? props.labels}
            selected={view()}
            onSelect={setView}
            titled
            sideBySide="wide"
            switchPlacement="below"
            actions={
              <EncounterActions
                battle={props}
                view={view}
                showTarget={() => setView('target')}
              />
            }
            first={
              <OwnBoardPanel
                preferences={props.preferences}
                label={props.labels.own}
                testId={props.testId}
                cells={props.own}
                ships={props.ownShips}
                roster={props.ownRoster}
                hasOwnFleet={props.ships}
                activeCell={props.opponentTarget}
                finished={props.finished}
                focus={panelFocus(props.liveFocus, view(), 'own')}
              />
            }
            second={<RivalWaters battle={props} view={view} />}
          />
        )}
      </Show>
    </Section>
  );
}

function createView(props: PanelProps) {
  const [localView, setLocalView] = createSignal<BoardView>('own');
  const view = (): BoardView => props.view ?? localView();
  const setView = (next: BoardView): void => {
    if (next !== 'target') {
      (props.cancelLock ?? props.cancelAim)?.();
    }
    if (props.onSelectView !== undefined) props.onSelectView(next);
    else setLocalView(next);
  };
  createSteadyEffect(
    () => (props.view === undefined ? props.interactive || props.won : false),
    (targeting) => {
      if (targeting) setLocalView('target');
    }
  );
  return { view, setView };
}

function fleetSummaryLabel(ships: readonly FleetRosterShip[]): string {
  const afloat = ships.filter((ship) => !ship.sunk).length;
  const total = ships.length;
  return t`${afloat}/${total} afloat`;
}

function RoundHint(props: {
  anchor: string | null;
  choices: readonly { id: 'row' | 'column' | 'pulse'; name: string }[];
  testId: string;
}): JSX.Element {
  const left = () =>
    props.choices
      .map((power) => roundInstruction(power.id, power.name))
      .join('  ');
  return (
    <Narrative
      purpose="guidance"
      update="event"
      testId={`${props.testId}-patterns`}
      dataSet={{ 'battleship-rounds': 'true' }}
    >
      {props.anchor
        ? t`${props.anchor.toUpperCase()} · ◎ Single`
        : t`Tap a center`}{' '}
      · {left()}
    </Narrative>
  );
}

export function FleetPosition(props: {
  publicRecord: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  const preview = useGameBoardPreview();
  return (
    <Show when={!preview()} fallback={props.publicRecord}>
      {props.children}
    </Show>
  );
}
