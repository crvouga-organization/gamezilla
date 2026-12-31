import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useUiCue } from '@platform/ui-client/theme-context';
import {
  TileBoard,
  type TileBoardPiece,
  type TileBoardTile,
} from '@product/game-board-ui-client/tile-board';
import { createMemo } from 'solid-js';
import { useWarehouseGestures } from './gestures';
import { relayArt } from './relay';
import { roomArt } from './room-piece';
import { type Target, WarehouseTargets } from './view-tools';
import styles from './warehouse.module.css';

type Depot = {
  width: number;
  floor: string;
  cargo: readonly { symbol: string }[];
};
type Frame = {
  portals?: readonly string[] | undefined;
  rooms?: readonly number[] | undefined;
  boxes: readonly number[];
  bots: readonly number[];
  used: readonly number[];
};
type Relay = {
  board: Depot;
  frame: Frame;
  revision: number;
  powered: boolean;
  players: readonly (string | null)[];
  identity: string;
  disabled: boolean;
  solved: boolean;
  walkEnabled: boolean;
  onDirection: (
    direction: 'up' | 'down' | 'left' | 'right',
    repeated?: boolean
  ) => void;
  onSquare: (target: number) => void;
};
export function useLegend() {
  const { t } = useLingui();
  return (): Record<string, string> => ({
    O: t`Amber room`,
    o: t`Amber room center`,
    P: t`Mint room`,
    p: t`Mint room center`,
    '1': t`Robot 1`,
    '2': t`Robot 2`,
    ' ': t`Floor`,
    '#': t`Wall`,
    '.': t`Goal`,
    $: t`Crate`,
    '~': t`Ice`,
    H: t`Heavy`,
    '0': t`Portal A`,
    '9': t`Portal B`,
    '!': t`Switch`,
    '|': t`Gate`,
    '>': t`Enter from left`,
    '<': t`Enter from right`,
    '^': t`Enter from below`,
    v: t`Enter from above`,
    R: t`Amber triangle crate`,
    B: t`Mint diamond crate`,
    r: t`Amber triangle goal`,
    b: t`Mint diamond goal`,
    '=': t`Ice floor`,
    '%': t`Cracked floor`,
    pit: t`Collapsed floor`,
    T: t`Toggle switch`,
    active: t`Active toggle switch`,
    G: t`Toggle door`,
    open: t`Open gate`,
    D: t`Lock`,
    k: t`Key`,
  });
}

function hasArt(key: string): key is keyof typeof relayArt {
  return Object.hasOwn(relayArt, key);
}
export function artOf(key: string) {
  return hasArt(key) ? relayArt[key] : undefined;
}

function pieces(board: Depot, frame: Frame, seat: number): TileBoardPiece[] {
  const piece = (
    id: string,
    at: number,
    key: string,
    tone: TileBoardPiece['tone']
  ) => {
    const width = board.width;
    assert.positiveInteger(width, 'depot board width must be positive');
    return {
      id,
      column: at % width,
      row: Math.floor(at / width),
      tone,
      glyph: key,
      art: artOf(key),
    };
  };
  return [
    ...(frame.rooms ?? []).map((at, i) => ({
      ...piece('room' + String(i), at, i ? 'P' : 'O', 'object'),
      art: roomArt(i, board, frame),
    })),
    ...frame.boxes.map((at, i) =>
      piece(
        'crate' + String(i),
        at,
        board.cargo[i]?.symbol ?? '$',
        board.floor[at] ===
          (board.cargo[i]?.symbol === 'R'
            ? 'r'
            : board.cargo[i]?.symbol === 'B'
              ? 'b'
              : '.')
          ? 'settled'
          : 'object'
      )
    ),
    ...frame.bots.map((at, i) =>
      piece(
        'robot' + String(i),
        at,
        (seat === i ? 'self' : '') + String(i + 1),
        'actor'
      )
    ),
  ];
}

function floorAt(tile: string, used: boolean, on: boolean) {
  if (used && tile === '%') return 'pit';
  if (used && tile === 'T') return 'active';
  if (used || '12$~HRBOP'.includes(tile)) return ' ';
  return (tile === '|' || tile === 'G') && on ? 'open' : tile;
}

function tiles(
  board: Depot,
  frame: Frame,
  names: Record<string, string>,
  on: boolean
): TileBoardTile[] {
  const width = board.width;
  assert.positiveInteger(width, 'depot board width must be positive');
  const occupants = new Map(
    frame.boxes.map((at, i) => [at, board.cargo[i]?.symbol])
  );
  frame.rooms?.forEach((at, i) => occupants.set(at, i ? 'P' : 'O'));
  frame.bots.forEach((at, i) => occupants.set(at, String(i + 1)));
  const used = new Set(frame.used);
  const latched =
    frame.used.filter((at) => board.floor[at] === 'T').length % 2 === 1;
  const out: TileBoardTile[] = [];
  for (let i = 0; i < board.floor.length; i += 1) {
    const tile = board.floor[i] ?? ' ';
    const key = floorAt(tile, used.has(i), tile === 'G' ? latched : on);
    const art = artOf(frame.portals?.includes(key) ? 'warp' + key : key);
    const occupant = occupants.get(i);
    const label = [
      String.fromCharCode(65 + (i % width)) + String(Math.floor(i / width) + 1),
      names[key],
      occupant && names[occupant],
    ]
      .filter(Boolean)
      .join(' ');
    out.push({
      label,
      terrain: tile === '#' || key === 'pit' ? 'solid' : 'open',
      marked: !!art,
      ...(art ? { markArt: art } : {}),
    });
  }
  return out;
}

function useSeatFeedback(props: Relay) {
  const cue = useUiCue();
  createSteadyEffect(
    () => ({
      identity: props.identity,
      seat: props.players.indexOf(props.identity),
    }),
    (now, prior) => {
      if (
        now.identity === prior?.identity &&
        now.seat >= 0 &&
        now.seat !== prior.seat
      )
        cue('tick');
    }
  );
}
function camera(board: Depot, frame: Frame, seat: number) {
  if (!frame.rooms) return;
  const positions = seat < 0 ? frame.bots : frame.bots.slice(seat, seat + 1);
  const width = board.width;
  const floorLen = board.floor.length;
  assert.positiveInteger(width, 'depot board width must be positive');
  assert.positiveInteger(floorLen, 'depot board floor must be non-empty');
  for (const marker of ['o', 'p']) {
    const center = board.floor.indexOf(marker);
    if (center < 0) continue;
    const x = center % width;
    const y = Math.floor(center / width);
    const near = positions.some((at) => {
      assert.positiveInteger(width, 'depot board width must be positive');
      return (
        Math.abs((at % width) - x) <= 1 &&
        Math.abs(Math.floor(at / width) - y) <= 1
      );
    });
    if (near)
      return {
        '--room-x': String((100 * (x + 0.5)) / width) + '%',
        '--room-y': String((100 * (y + 0.5) * width) / floorLen) + '%',
        '--room-scale': '1.35',
      };
  }
  return;
}

function depotRows(board: Depot): number {
  assert.positiveInteger(board.width, 'depot board width must be positive');
  return board.floor.length / board.width;
}

/** Join a free robot or move the current one in a shared warehouse. */
export function RelayFloor(props: Relay) {
  const { t } = useLingui();
  const legend = useLegend();

  const board = () => props.board;
  const frame = () => props.frame;
  const rows = () => depotRows(board());
  const seat = () =>
    props.disabled ? -1 : props.players.indexOf(props.identity);
  useSeatFeedback(props);
  const tap = (index: number) => props.onSquare(index);
  const step = (
    direction: Parameters<Relay['onDirection']>[0],
    repeated?: boolean
  ) => props.onDirection(direction, repeated);
  const gestures = useWarehouseGestures({
    puzzle: board,
    revision: () => props.revision,
    columns: () => board().width,
    rows,
    step,
    tap,
  });

  const cells = createMemo(() =>
    tiles(board(), frame(), legend(), props.powered)
  );
  const targets = useRelayTargets(props, cells);
  const actors = createMemo(() => pieces(board(), frame(), seat()));
  return (
    <div class={styles['roomView']} style={camera(board(), frame(), seat())}>
      <TileBoard
        boardTheme="warehouse"
        label={t`Co-op warehouse`}
        testId="relay-board"
        size="fill"
        disabled={props.disabled}
        columns={board().width}
        rows={rows()}
        tiles={cells()}
        pieces={actors()}
        bindPointerInput={gestures.bind}
        onDirection={step}
        onTile={tap}
        boardTool={
          <WarehouseTargets
            columns={board().width}
            rows={rows()}
            targets={targets()}
            tap={tap}
          />
        }
        inputDescription={
          props.disabled
            ? t`Read-only warehouse`
            : t`Tap an available robot to join. Tap a floor square to walk or an adjacent crate to push. Swipe, use arrows or WASD.`
        }
      />
    </div>
  );
}

function relayMoveTargets(
  width: number,
  frame: Frame,
  currentTiles: readonly TileBoardTile[],
  at: number
): Target[] {
  assert.positiveInteger(width, 'depot board width must be positive');
  const moves: Target[] = [];
  for (const index of [at - width, at + width, at - 1, at + 1]) {
    const tile = currentTiles[index];
    if (
      tile?.terrain !== 'open' ||
      frame.bots.includes(index) ||
      (Math.abs(index - at) !== width &&
        Math.floor(index / width) !== Math.floor(at / width))
    )
      continue;
    moves.push({
      index,
      label: tile.label,
      kind: frame.boxes.includes(index) ? 'push' : 'walk',
    });
  }
  return moves;
}

function useRelayTargets(props: Relay, cells: () => TileBoardTile[]) {
  const { t } = useLingui();
  const board = () => props.board;
  const frame = () => props.frame;
  const seat = () => props.players.indexOf(props.identity);
  return createMemo(() => {
    if (props.disabled) return [];
    const currentFrame = frame();
    const robots = currentFrame.bots.flatMap<Target>((index, i) =>
      props.players[i]
        ? []
        : [{ index, label: t`Take robot ${i + 1}`, kind: 'join' as const }]
    );
    const at = currentFrame.bots[seat()];
    if (at === undefined || !props.walkEnabled || props.solved) return robots;
    return [
      ...robots,
      ...relayMoveTargets(board().width, currentFrame, cells(), at),
    ];
  });
}
