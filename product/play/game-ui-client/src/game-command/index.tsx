import { ArrowKeyGroup } from '@platform/ui-client/arrow-key-group';
import { TestCommandProbe } from '@platform/ui-client/test-command-probe';
import { SwapText } from '@platform/ui-client/text';

export { GameRule } from '../game-option-field/index';
export { StageDetails } from '../game-session-layout/fixed-game-session';

import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { ActionTask } from '@platform/ui-semantic-client/semantic-action';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

type Stage = 'lobby' | 'task' | 'step';
type Plan = { scope: Stage; primary: boolean; task?: ActionTask };
const commands = {
  'find-rival': { scope: 'step', primary: true },
  'stop-search': { scope: 'step', primary: false },
  'offer-draw': { scope: 'task', primary: false, task: 'draw' },
  'accept-draw': { scope: 'task', primary: true, task: 'accept' },
  'decline-draw': { scope: 'task', primary: false, task: 'cancel' },
  'choose-setup': { scope: 'task', primary: true },
  'request-rematch': { scope: 'task', primary: false, task: 'refresh' },
  'decline-rematch': { scope: 'task', primary: false, task: 'cancel' },
  'accept-rematch': { scope: 'task', primary: true, task: 'accept' },
  randomize: { scope: 'lobby', primary: false },
  start: { scope: 'lobby', primary: true },
  'change-options': { scope: 'lobby', primary: false },
  'claim-win': { scope: 'task', primary: true, task: 'claim' },
  'accept-invite': { scope: 'lobby', primary: true },
  'decline-invite': { scope: 'lobby', primary: false },
  'join-seat': { scope: 'lobby', primary: true },
  'open-table': { scope: 'lobby', primary: true },
  reclaim: { scope: 'task', primary: true },
  move: { scope: 'task', primary: false },
} as const satisfies Record<string, Plan>;

type Request =
  | { intent: Exclude<keyof typeof commands, 'open-table'> }
  | { intent: 'find-opponent'; rematchOffered: boolean }
  | { intent: 'readiness'; ready: boolean; quiet?: boolean | undefined }
  | { intent: 'open-table'; quiet?: boolean | undefined }
  | { intent: 'rematch' | 'new-game'; cancelled: boolean };

function gameCommandPolicy(request: Request): Plan {
  switch (request.intent) {
    case 'find-opponent':
      return {
        scope: 'task',
        primary: !request.rematchOffered,
        task: 'opponent',
      };
    case 'readiness':
      return { scope: 'lobby', primary: !request.ready && !request.quiet };
    case 'open-table':
      return { scope: 'lobby', primary: !request.quiet };
    case 'rematch':
      return {
        scope: 'task',
        primary: !request.cancelled,
        task: 'refresh',
      };
    case 'new-game':
      return { scope: 'task', primary: request.cancelled, task: 'new-game' };
    default:
      return commands[request.intent];
  }
}

function useCommandFailure(): (request: Request) => string {
  const { t } = useLingui();
  const plain = (intent: keyof typeof commands): string =>
    (
      ({
        'find-rival': t`Couldn't start the search.`,
        'stop-search': t`Couldn't stop the search.`,
        'offer-draw': t`Couldn't offer a draw.`,
        'accept-draw': t`Couldn't accept the draw.`,
        'decline-draw': t`Couldn't decline the draw.`,
        'choose-setup': t`Couldn't save your setup.`,
        'request-rematch': t`Couldn't ask for a rematch.`,
        'decline-rematch': t`Couldn't decline the rematch.`,
        'accept-rematch': t`Couldn't accept the rematch.`,
        randomize: t`Couldn't make a random setup.`,
        start: t`Couldn't start the game.`,
        'change-options': t`Couldn't change the game settings.`,
        'claim-win': t`Couldn't claim the win.`,
        'accept-invite': t`Couldn't accept the invitation.`,
        'decline-invite': t`Couldn't decline the invitation.`,
        'join-seat': t`Couldn't take the seat.`,
        'open-table': t`Couldn't open the table.`,
        reclaim: t`Couldn't take your seat back.`,
        move: t`Couldn't make that move.`,
      }) satisfies Record<keyof typeof commands, string>
    )[intent];
  return (request) => {
    switch (request.intent) {
      case 'find-opponent':
        return t`Couldn't start the search.`;
      case 'readiness':
        return request.ready
          ? t`Couldn't take back your ready.`
          : t`Couldn't mark you ready.`;
      case 'rematch':
        return t`Couldn't start a rematch.`;
      case 'new-game':
        return t`Couldn't start a new game.`;
      default:
        return plain(request.intent);
    }
  };
}

type Command = Request & {
  label: JSX.Element;
  run: () => Promise<void>;
  disabled?: boolean;
  describedBy?: string | undefined;
  loadingLabel?: JSX.Element;
  acknowledgement?: string;
  dataSet?: ComponentDataSet;
};

/** A command with no visible outcome supplies an acknowledgement; a failure names the command that did not happen. */
export function GameCommand(props: Command): JSX.Element {
  const failure = useCommandFailure();
  const action = useOperation({
    operation: () => props.run(),
    labels: {
      get idle() {
        return (
          <Show when={props.intent === 'readiness'} fallback={props.label}>
            <SwapText>{props.label}</SwapText>
          </Show>
        );
      },
      get loading() {
        return (
          <Show when={props.loadingLabel} fallback={<Trans>Working…</Trans>}>
            {props.loadingLabel}
          </Show>
        );
      },
      get success() {
        return props.acknowledgement;
      },
      get error() {
        return failure(props);
      },
    },
    get disabled() {
      return props.disabled;
    },
  });
  const plan = () => gameCommandPolicy(props);
  return (
    <Action
      operation={action}
      describedBy={props.describedBy}
      purpose={plan().primary ? 'primary' : 'alternative'}
      scope={plan().scope}
      task={plan().task}
      dataSet={props.dataSet}
    />
  );
}

import { LightbulbIcon, ScrollTextIcon } from '@platform/ui-client/icons';
import { createMemo } from 'solid-js';
import { GameActionBar, type GameActionItem } from '../game-action-bar/index';

type TurnIntent =
  | 'move'
  | 'place-horizontal'
  | 'place-vertical'
  | 'pass'
  | 'take-control'
  | 'suggest-move'
  | 'undo'
  | 'restart'
  | 'companion-hint'
  | 'learn';
export type TurnOperation = {
  readonly intent: TurnIntent;
  readonly id: string;
  readonly testId: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly selected?: boolean | undefined;
  readonly run: () => void;
};

type Tasks = (
  | { scope: 'board' | 'practice' | 'session' | 'result' }
  | { scope: 'review'; previous: () => void; next: () => void }
) & {
  name?: string;
  children?: JSX.Element;
  dataSet?: ComponentDataSet;
  operations?: readonly TurnOperation[];
};

const symbols = {
  move: 'move',
  'place-horizontal': 'wall-h',
  'place-vertical': 'wall-v',
  pass: 'skip',
  'take-control': 'play',
  'suggest-move': 'move',
  undo: 'undo',
  restart: 'redo',
  'companion-hint': LightbulbIcon,
  learn: ScrollTextIcon,
} as const satisfies Record<TurnIntent, GameActionItem['icon']>;

function turnItem(operation: TurnOperation): GameActionItem {
  return {
    id: operation.id,
    label: operation.label,
    icon: symbols[operation.intent],
    emphasis: operation.intent === 'pass' ? 'primary' : undefined,
    pressed: operation.selected,
    testId: operation.testId,
    disabled: !operation.enabled,
    onPress: operation.run,
  };
}

function TaskGroup(props: { tasks: Tasks }): JSX.Element {
  const items = createMemo(() => props.tasks.operations?.map(turnItem) ?? []);
  return (
    <GameActionBar
      items={items()}
      aria-label={props.tasks.name}
      width={
        props.tasks.scope === 'session' || props.tasks.scope === 'result'
          ? 'content'
          : 'full'
      }
      dataSet={
        props.tasks.scope === 'review'
          ? {
              ...props.tasks.dataSet,
              'move-steps': '',
              'action-group': 'steps',
            }
          : props.tasks.dataSet
      }
    >
      {props.tasks.children}
    </GameActionBar>
  );
}

/** Legal operations are identified independently of their position so a changing turn preserves focus. */
export function TurnActions(props: Tasks): JSX.Element {
  const { t } = useLingui();
  const review = () => (props.scope === 'review' ? props : undefined);
  return (
    <Show when={review()} fallback={<TaskGroup tasks={props} />}>
      {(moves) => {
        useOwnReview();
        return (
          <ArrowKeyGroup
            aria-label={t`Moves. The left and right arrow keys step through them.`}
            onPrevious={moves().previous}
            onNext={moves().next}
            testId="multiplayer-moves"
          >
            <TaskGroup tasks={props} />
          </ArrowKeyGroup>
        );
      }}
    </Show>
  );
}

import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { SessionOptions } from '@platform/ui-semantic-client/semantic-surface';
import {
  type MatchFacts,
  matchPlan,
  type SessionFacts,
  sessionPlan,
  useCommandSpace,
} from '../game-action-bar/index';
import {
  GameMoveList,
  type GameMoveListEntry,
  type GameMoveListProps,
} from '../game-move-list/index';
import { useOwnReview } from '../game-watching/index';

export type { GameMoveListEntry as RecordedMove };
export function MoveRecord(
  props: Pick<
    GameMoveListProps,
    'moves' | 'current' | 'onSelect' | 'heading' | 'ended' | 'dataSet'
  > & {
    earlier?: JSX.Element;
    source: 'session' | 'replay' | 'match' | 'analysis';
  }
): JSX.Element {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const analysis = () => props.source === 'analysis';
  return (
    <GameMoveList
      locked={
        (analysis() || props.source === 'replay') && session?.readOnly === true
      }
      layout="table"
      aria-label={analysis() ? t`Moves in this line` : t`Moves played`}
      perTurn={1}
      current={props.current}
      moves={props.moves}
      onSelect={props.onSelect}
      leading={props.earlier}
      heading={props.heading}
      stripKey={t`Moves`}
      wrap={props.source === 'session'}
      ended={props.ended}
      dataSet={
        analysis() ? { ...props.dataSet, record: 'analysis' } : props.dataSet
      }
    />
  );
}

type Decisions = {
  facts: SessionFacts;
  all: (done?: () => void) => JSX.Element;
  review: () => void;
  history: () => void;
  confirm: (choice: 'resign' | 'cancel') => void;
};
function DirectDecisions(props: Decisions): JSX.Element {
  const space = useCommandSpace();
  const { t } = useLingui();
  const choices = createMemo(() => sessionPlan(props.facts, space.capacity()));
  return (
    <>
      <Show when={choices().direct.includes('moves')}>
        <Action
          purpose="alternative"
          label={<Trans>Moves</Trans>}
          task="list"
          disabled={props.facts.record === 'empty'}
          run={props.review}
          dataSet={{ testid: 'game-session-review-moves' }}
        />
      </Show>
      <Show when={choices().direct.includes('history')}>
        <Action
          purpose="alternative"
          label={<Trans>History</Trans>}
          name={t`History and stats`}
          task="history"
          run={props.history}
          dataSet={{ testid: 'game-session-history-stats' }}
        />
      </Show>
      <Show when={choices().direct.includes('resign')}>
        <Action
          purpose="request-removal"
          label={<Trans>Resign</Trans>}
          task="resign"
          run={() => props.confirm('resign')}
          dataSet={{ testid: 'game-session-resign' }}
        />
      </Show>
      <Show when={choices().direct.includes('cancel')}>
        <Action
          purpose="request-removal"
          label={<Trans>Cancel game</Trans>}
          task="cancel"
          run={() => props.confirm('cancel')}
          dataSet={{ testid: 'game-session-cancel' }}
        />
      </Show>
      <Show when={choices().menu}>
        <SessionOptions
          name={t`Game menu`}
          resumeLabel={t`Back to the game`}
          choices={(close) => props.all(close)}
        />
      </Show>
    </>
  );
}
export function SessionDecisions(props: Decisions): JSX.Element {
  const space = useCommandSpace();
  return (
    <Show when={space.separated()} fallback={<DirectDecisions {...props} />}>
      <Section
        purpose="workflow"
        dataSet={{ testid: 'game-session-commands-inline' }}
      >
        {props.all()}
      </Section>
    </Show>
  );
}

export function GameResponse(props: {
  facts: SessionFacts;
  resign: () => void;
  offer?: () => Promise<void>;
  /**
   * The game is over: the answers that were on offer stay where they were,
   * unusable, so the commands beside them don't move.
   */
  spent?: boolean;
}): JSX.Element {
  const space = useCommandSpace();
  const choices = createMemo(() => sessionPlan(props.facts, space.capacity()));
  return (
    <Show when={!space.separated()}>
      <Show when={props.facts.play.canOfferDraw && props.offer}>
        {(offer) => (
          <GameCommand
            intent="offer-draw"
            label={<Trans>Draw</Trans>}
            disabled={props.spent === true}
            dataSet={{
              testid: props.spent
                ? 'game-session-offer-spent'
                : choices().menu
                  ? 'game-session-offer-draw'
                  : 'game-session-offer',
            }}
            run={offer()}
          />
        )}
      </Show>
      <Show
        when={
          props.facts.play.canResign &&
          (!props.offer || !props.facts.play.canAnswerDraw)
        }
      >
        <Action
          purpose="request-removal"
          label={<Trans>Resign</Trans>}
          task="resign"
          disabled={props.spent === true}
          run={props.resign}
          dataSet={{
            testid: props.spent
              ? 'game-session-resign-spent'
              : choices().menu
                ? props.offer
                  ? 'game-session-resign-now'
                  : 'play-bots-resign-now'
                : 'game-session-resign',
          }}
        />
      </Show>
    </Show>
  );
}

export function MatchDecisions(props: {
  facts: MatchFacts;
  flip: JSX.Element;
  moves: JSX.Element;
  response: (state: {
    leave: MatchFacts['leave'];
    more: boolean;
  }) => JSX.Element;
  other: JSX.Element;
}): JSX.Element {
  const space = useCommandSpace();
  const choices = createMemo(() => matchPlan(props.facts, space.capacity()));
  return (
    <>
      <Show when={choices().direct.includes('flip')}>{props.flip}</Show>
      <Show when={choices().direct.includes('moves')}>{props.moves}</Show>
      {props.response({
        get leave() {
          return choices().leave;
        },
        get more() {
          return choices().menu;
        },
      })}
      <Show when={choices().menu}>{props.other}</Show>
    </>
  );
}

export { type NextActor, TurnUpdate } from '../game-turn-pill/index';

export function SessionConformance(props: {
  request: string;
  change: (value: string) => void;
  send: () => Promise<void>;
  observation: string;
}) {
  return (
    <TestCommandProbe
      commandLabel="Game Session conformance command"
      sendLabel="Send game choice"
      command={props.request}
      onCommandInput={props.change}
      onSend={() => {
        void props.send();
      }}
      commandTestId="game-session-command-input"
      sendTestId="game-session-command-send"
      readoutTestId="game-session-debug"
      readout={props.observation}
    />
  );
}
