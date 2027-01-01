import { plural } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadySignal } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';
import type { RoomPuzzlePack } from '@product/game-puzzle-client/puzzle-packs-client';
import {
  ChangeRelay,
  relayRows,
  roomRelay,
} from '@product/sokoban-shared/relay-room';
import { delivered, readDepot } from '@product/sokoban-shared/relay-rules';
import {
  useSpaceRoomCommand,
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from '@product/spaces-client/use-space-room-selector';
import { createMemo, createSignal } from 'solid-js';
import { holdToRepeat, tapToStep } from './sokoban-preferences';
import type { RelayProps } from './sokoban-relay-board';
import type { PublishPuzzle } from './sokoban-relay-editor';

const RelayControls = deferredComponent(
  () => import('./relay-controls'),
  'RelayControls'
);
const RelayBoard = deferredComponent(
  () => import('./sokoban-relay-board'),
  'RelayBoard'
);
const RelayEditor = deferredComponent(
  () => import('./sokoban-relay-editor'),
  'RelayEditor'
);
export function preloadRoomPuzzles() {
  return Promise.all([RelayBoard.preload(), RelayEditor.preload()]);
}

function useShifts(props: RelayProps) {
  const { t } = useLingui();
  return () =>
    [
      [
        t`Twin lanes`,
        props.run.players.includes(null) && !props.disabled
          ? t`Push each crate onto its ring. Switch movers to control the other robot.`
          : t`Push each crate onto its ring. Each mover controls one lane.`,
      ],
      [
        t`Hold the line`,
        t`Stand on the arrow switch. Keep it down until the gate is clear.`,
      ],
      [
        t`Key exchange`,
        t`Pick up a key. Either robot can spend it by walking into a lock.`,
      ],
      [
        t`Special delivery`,
        t`Push a crate into a portal. Your partner can finish the delivery at the other end.`,
      ],
      [t`Cold storage`, t`Ice slides until it hits an obstacle or a goal.`],
      [
        t`Heavy lifting`,
        t`Line up behind the weight. The front robot pushes both of you forward.`,
      ],
      [
        t`Night shift`,
        t`Share a key and hold the gate before sending the second crate through the portal.`,
      ],
      [
        t`Cross traffic`,
        t`Keep the switch down until your partner crosses. Leave room to turn.`,
      ],
      [
        t`Back entrance`,
        t`Open a route to the far side before sending the crate through.`,
      ],
      [t`Closing time`, t`Clear the lock before lining up to move the weight.`],
      [
        t`Signal yard`,
        t`Match triangles and diamonds. Cross cracked tiles once, follow arrows and slide over ice. Step on the round switch to toggle the door.`,
      ],
      [
        t`Through freight`,
        t`Send each sliding crate through its portal. Momentum carries it to the goal.`,
      ],
      ...useRoomTitles(),
    ] as const;
}
function useRoomTitles() {
  const { t } = useLingui();
  return [
    [
      t`Carry inside`,
      t`Push through the open side. The room on the right shows the inside of the small square.`,
    ],
    [
      t`Lower the lift`,
      t`Push the room down into the lower lane. Switch movers and send the crate through.`,
    ],
    [
      t`Double hull`,
      t`The amber room holds a mint room. Push through both interiors to reach the outer goal.`,
    ],
  ] as const;
}

function useRestart(props: RelayProps) {
  const { t } = useLingui();
  const [asked, setAsked] = createSteadySignal(
    () => [props.run.revision, props.identity, props.disabled] as const,
    () => false
  );
  const allowed = () =>
    !props.disabled &&
    props.run.players.includes(props.identity) &&
    props.run.frame.moves > 0;
  const cancel = () => setAsked(false);
  return {
    request: () => setAsked(allowed()),
    Dialog: () => (
      <Confirmation
        consequence="destructive"
        visible={asked() && allowed()}
        title={t`Restart for everyone?`}
        message={t`Both movers start over. This clears the move history and any saved checkpoint.`}
        confirmLabel={t`Restart puzzle`}
        cancelLabel={t`Keep playing`}
        onCancel={cancel}
        onConfirm={() => {
          if (!asked() || !allowed()) return;
          cancel();
          props.send({ type: 'reset' });
        }}
      />
    ),
  };
}

function puzzleActivities(
  props: RelayProps,
  publish: PublishPuzzle,
  restart: ReturnType<typeof useRestart>,
  setBlocked: (revision: number) => void
): Pick<RoomPuzzlePack, 'Board' | 'Editor' | 'Controls'> {
  return {
    Controls: (options) => (
      <RelayControls
        run={props.run}
        identity={props.identity}
        send={props.send}
        close={options.close}
      />
    ),
    Board: () => (
      <>
        <RelayBoard
          run={props.run}
          identity={props.identity}
          disabled={props.disabled}
          send={props.send}
          tap={props.tap}
          repeat={props.repeat}
          onBlocked={setBlocked}
        />
        <restart.Dialog />
      </>
    ),
    Editor: (editor) => (
      <PuzzleEditor
        run={props.run}
        identity={props.identity}
        disabled={props.disabled}
        publish={publish}
        close={editor.close}
        registerClose={editor.registerClose}
      />
    ),
  };
}
export function useWarehousePuzzles(
  props: RelayProps,
  publish: PublishPuzzle
): RoomPuzzlePack {
  const [blocked, setBlocked] = createSignal(-1);
  const progress = useProgress(props, blocked);
  const restart = useRestart(props);
  return {
    get activity() {
      return progress.activity;
    },
    get title() {
      return progress.title;
    },
    get description() {
      return progress.description;
    },
    get items() {
      return progress.items;
    },
    get selected() {
      return props.run.level;
    },
    get solved() {
      return props.run.solved;
    },
    get complete() {
      return progress.complete;
    },
    get status() {
      return progress.status;
    },
    get disabled() {
      return props.disabled;
    },
    get occupied() {
      return props.run.players.some(Boolean);
    },
    get seat() {
      return props.run.players.indexOf(props.identity);
    },
    get vacant() {
      return props.run.players.indexOf(null);
    },
    get canUndo() {
      return props.run.history.length > 0;
    },
    get canRestart() {
      return props.run.frame.moves > 0;
    },
    ...roomActions(props),
    restart: restart.request,
    ...puzzleActivities(props, publish, restart, setBlocked),
  };
}
export function useRoomPack(identity: () => string): RoomPuzzlePack {
  const hold = holdToRepeat.use();
  const tap = tapToStep.use();
  const run = useSpaceRoomSelector(roomRelay);
  const dispatch = useSpaceRoomDispatch();
  const command = useSpaceRoomCommand();
  const device = useSpaceSessionStatus();
  const controls: RelayProps = {
    get identity() {
      return identity();
    },
    get run() {
      return run();
    },
    get repeat() {
      return hold();
    },
    get tap() {
      return tap();
    },
    get disabled() {
      return !!device?.readOnly;
    },
    send(action) {
      if (!device?.readOnly)
        dispatch(ChangeRelay({ revision: run().revision, action }));
    },
  };
  return useWarehousePuzzles(controls, async (rows, signal) => {
    if (device?.readOnly) return 'refused';
    const receipt = command(
      ChangeRelay({
        revision: run().revision,
        action: { type: 'publish', rows },
      })
    );
    if (!receipt) return 'refused';
    return (await receipt.wait({ signal, timeoutMs: 15_000 })).kind;
  });
}
function roomActions(
  props: RelayProps
): Pick<RoomPuzzlePack, 'select' | 'take' | 'leave' | 'undo'> {
  return {
    select: (level) => props.send({ type: 'select', level }),
    take: () => {
      const seat = props.run.players.indexOf(null);
      if (seat === 0 || seat === 1) props.send({ type: 'join', seat });
    },
    leave: () => props.send({ type: 'leave' }),
    undo: () => props.send({ type: 'undo' }),
  };
}

function PuzzleEditor(
  props: Pick<RelayProps, 'run' | 'identity' | 'disabled'> & {
    publish: PublishPuzzle;
    close: () => void;
    registerClose: ((request: () => void) => void) | undefined;
  }
) {
  return (
    <RelayEditor
      initial={relayRows(props.run)}
      disabled={props.disabled || !props.run.players.includes(props.identity)}
      cancel={props.close}
      registerClose={props.registerClose}
      save={props.publish}
    />
  );
}

function useTurn(props: RelayProps) {
  const { t } = useLingui();
  return () => {
    const turn = props.run.frame.turn;
    if (turn === undefined) return undefined;
    const seat = props.run.players.indexOf(props.identity);
    if (seat === turn) return t`Your turn`;
    if (seat < 0) return t`Mover ${turn + 1}’s turn`;
    return props.run.players.includes(null)
      ? t`Mover ${turn + 1}’s turn. Switch mover to play it.`
      : t`Partner’s turn`;
  };
}

function useStatus(
  props: RelayProps,
  board: { count: () => number; blocked: () => boolean; keyed: () => boolean }
) {
  const { t } = useLingui();
  const turn = useTurn(props);
  const work = () => {
    const { moves, pushes } = props.run.frame;
    const walked = plural(moves, { one: '# move', other: '# moves' });
    const pushed = plural(pushes, { one: '# push', other: '# pushes' });
    return t`${walked} · ${pushed}`;
  };
  const tally = () => {
    const { boxes, keys } = props.run.frame;
    const progress = t`${board.count()} of ${boxes.length} delivered · ${work()}`;
    if (!board.keyed() && keys === 0) return progress;
    const held = plural(keys, { one: '# key', other: '# keys' });
    return t`${progress} · ${held}`;
  };
  return () => {
    if (board.blocked()) return t`Blocked. Check the path.`;
    if (board.count() === props.run.frame.boxes.length)
      return t`Solved in ${work()}`;
    const mine = turn();
    return mine === undefined ? tally() : t`${mine} · ${tally()}`;
  };
}

function useProgress(props: RelayProps, blocked: () => number) {
  const { t } = useLingui();
  const titles = useShifts(props);
  const frame = () => props.run.frame;
  const rows = createMemo(() => relayRows(props.run).join('\n'));
  const depot = createMemo(() => readDepot(rows().split('\n')));
  const count = () => delivered(depot(), frame());
  const milestone = () => {
    const before = props.run.history.at(-1);
    if (!before || before.pushes === frame().pushes) return undefined;
    return count() > delivered(depot(), before) ? 'crate-home' : 'push';
  };
  const status = useStatus(props, {
    count,
    blocked: () => blocked() === props.run.revision,
    keyed: () => /[kD]/.test(depot().floor),
  });
  const items = createMemo(() => [
    ...titles().map(([title, hint], id) => ({ id, title, hint })),
    ...(props.run.custom
      ? [{ id: -1, title: t`Custom puzzle`, hint: t`Deliver all the crates.` }]
      : []),
  ]);
  return {
    get activity() {
      return {
        moves: frame().moves,
        milestone: milestone(),
        blocked: blocked() === props.run.revision,
      };
    },
    get title() {
      return t`Twin lanes`;
    },
    get description() {
      return t`Switch between two movers or let a friend join in this space.`;
    },
    get items() {
      return items();
    },
    get complete() {
      return count() === frame().boxes.length;
    },
    get status() {
      return status();
    },
  };
}
