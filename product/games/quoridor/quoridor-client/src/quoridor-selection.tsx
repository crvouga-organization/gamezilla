import { t } from '@lingui/core/macro';

import { createSteadyEffect } from '@platform/clock-client/steady';
import type {
  GameFrameAction,
  GameFrameBoardProps,
} from '@platform/turn-game-shared/game-frame';

import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import type { Continuation } from '@platform/ui-semantic-client/semantic-action';
import { useFeedback } from '@platform/ui-semantic-client/semantic-status';
import { quoridorPlayerName } from '@product/quoridor-board-client/position';
import type { Quoridor } from '@product/quoridor-shared/quoridor-geometry';
import type { RouteTrial } from '@product/quoridor-shared/quoridor-training';
import {
  blockedQuoridorPlayers,
  wallRefusal,
} from '@product/quoridor-shared/quoridor-walls';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import {
  type QuoridorTool,
  quoridorBlockedCrossings,
  quoridorBoardCells,
  quoridorBoundary,
  quoridorWallMessage,
  withWallPreview,
} from './quoridor-board-cells';
import {
  quoridorConfirmWalls,
  quoridorLegalMoves,
} from './quoridor-preferences';

type BoardState = {
  readonly game: Accessor<Quoridor>;
  readonly mustPass: Accessor<boolean>;
  readonly tool: Accessor<QuoridorTool>;
  readonly refusal: Accessor<string>;
  readonly actions: Accessor<readonly GameFrameAction[]>;
  readonly setRefusal: (message: string) => void;
  readonly setTool: (tool: QuoridorTool) => void;
};

export type TrialExample = {
  readonly trial: RouteTrial;
  readonly entry: Continuation;
  readonly playback: Continuation;
  available: Accessor<boolean>;
  step: Accessor<number | null>;
  seek: (step: number | null) => void;
  line: Accessor<readonly Quoridor[]>;
  frame: Accessor<Quoridor | undefined | null>;
};

export type QuoridorProps = GameBoardProps & {
  readonly viewer?: GameFrameBoardProps['viewer'] | undefined;
  readonly hintCells?: readonly string[] | undefined;
  readonly training?:
    | {
        readonly start: Quoridor;
        readonly trial: RouteTrial;
        readonly example?: TrialExample;
        readonly hint?: string | undefined;
      }
    | undefined;
};

export type BoardViewProps = Pick<
  QuoridorProps,
  | 'position'
  | 'syncKey'
  | 'interactive'
  | 'onAction'
  | 'training'
  | 'hintCells'
  | 'testId'
  | 'completedReplay'
  | 'finalPosition'
  | 'viewer'
> & { readonly state: BoardState };

function wallMessage(
  game: Quoridor,
  action: string,
  reason: ReturnType<typeof wallRefusal>
) {
  if (reason !== 'blocks-path')
    return quoridorWallMessage(reason, game.mode, game.size);
  const names = blockedQuoridorPlayers(game, action)
    .map((seat) => quoridorPlayerName(game, seat))
    .join(', ');
  return t`Closes the last path for ${names}.`;
}

function previewMessage(
  props: BoardViewProps,
  action: string,
  reason: ReturnType<typeof wallRefusal>,
  confirmWalls: boolean
): string {
  const game = props.state.game();
  const boundary = quoridorBoundary(action);
  if (reason !== null)
    return `${boundary}. ${wallMessage(game, action, reason)}`;
  const note = confirmWalls
    ? wallMessage(game, action, reason)
    : props.state.tool() === 'move'
      ? t`Release to place.`
      : t`Tap to place this wall.`;
  return `${boundary}. ${quoridorBlockedCrossings(action, game.size)} ${note}`;
}

function boardMessage(
  props: BoardViewProps,
  proposal: WallProposal,
  confirmWalls: boolean
): string {
  const game = props.state.game();
  if (props.finalPosition !== undefined || game.winner !== null)
    return t`Game finished. Choose a move in the moves list to see the board at that point.`;
  if (!props.interactive)
    return t`Waiting for ${quoridorPlayerName(game, game.turn)} to move. This board is read-only.`;
  if (props.state.mustPass())
    return t`No legal move or wall. Pass to continue.`;
  const action = proposal.previewAction();
  if (action !== null)
    return previewMessage(
      props,
      action,
      proposal.previewRefusal(),
      confirmWalls
    );
  const refused = props.state.refusal();
  if (refused !== '') return refused;
  return (game.remaining[game.turn] ?? 0) === 0
    ? quoridorWallMessage('no-walls', game.mode, game.size)
    : '';
}

function createWallHistory(props: BoardViewProps) {
  const gameCues = useGameCuePort();
  const [walls, setWalls] = createSignal<readonly string[]>([]);
  const selected = () => (props.interactive ? (walls().at(-1) ?? null) : null);
  const record = (wall: string) => {
    if (wall !== selected())
      setWalls((previous) => [...previous.slice(-31), wall]);
  };
  const orient = (tool: QuoridorTool) => {
    const wall = selected();
    if (wall && tool !== 'move') record(wall.slice(0, 2) + tool);
    props.state.setTool(tool);
    props.state.setRefusal('');
  };
  const rotate = () => {
    const wall = selected();
    if (!wall) return;
    const direction = wall.endsWith('h') ? 'v' : 'h';
    if (props.state.tool() === 'move') record(wall.slice(0, 2) + direction);
    else orient(direction);
    gameCues.play('select');
  };
  const undo = () => {
    const previous = walls().at(-2);
    if (!previous) return;
    setWalls(walls().slice(0, -1));
    if (props.state.tool() !== 'move')
      props.state.setTool(previous.endsWith('h') ? 'h' : 'v');
  };
  return {
    selected,
    record,
    orient,
    rotate,
    undo,
    canUndo: () => props.interactive && walls().length > 1,
    clear: () => setWalls([]),
  };
}

function createWallProposal(props: BoardViewProps) {
  const tool = (): QuoridorTool => props.state.tool();
  const [preview, setPreview] = createSignal<string | null>(null);
  const [directPreview, setDirectPreview] = createSignal<string | null>(null);
  const history = createWallHistory(props);
  const cancel = () => {
    history.clear();
    setDirectPreview(null);
    setPreview(null);
  };
  createSteadyEffect(
    () =>
      [
        props.position,
        props.syncKey,
        props.viewer,
        props.interactive || Boolean(props.training?.example?.frame()),
      ] as const,
    cancel
  );
  createSteadyEffect(
    () => tool() === 'move',
    (moving) => {
      if (moving) cancel();
    }
  );
  const previewAction = () => {
    if (!props.interactive) return null;
    const cell = preview();
    return (
      directPreview() ??
      history.selected() ??
      (tool() === 'move' || cell === null ? null : cell + tool())
    );
  };
  const selectedRefusal = createMemo(() => {
    const wall = history.selected();
    return wall === null ? null : wallRefusal(props.state.game(), wall);
  });
  const previewRefusal = createMemo(() => {
    const wall = previewAction();
    if (wall === history.selected()) return selectedRefusal();
    return wall === null ? null : wallRefusal(props.state.game(), wall);
  });
  return {
    previewAction,
    previewRefusal,
    selectedRefusal,
    ...history,
    setPreview,
    setDirectPreview,
    cancel,
  };
}

type WallProposal = ReturnType<typeof createWallProposal>;

function createSelectionCommands(
  props: BoardViewProps,
  proposal: WallProposal
) {
  const cue = useFeedback();
  const gameCues = useGameCuePort();
  const preference = quoridorConfirmWalls.use();
  const confirmWalls = () => props.training !== undefined || preference();
  const game = () => props.state.game();
  const tool = () => props.state.tool();
  const { selected, record, cancel } = proposal;
  const place = (action: string): void => {
    cancel();
    props.state.setRefusal('');
    props.state.setTool('move');
    props.onAction(action);
  };
  const placesAtOnce = (wall: string): boolean =>
    !confirmWalls() && wallRefusal(game(), wall) === null;
  const activate = (cell: string): void => {
    const action = tool() === 'move' ? cell : `${cell}${tool()}`;
    if (tool() !== 'move') {
      if (placesAtOnce(action)) place(action);
      else record(action);
      return;
    }
    props.state.setRefusal('');
    cancel();
    props.onAction(action);
  };
  const commit = () => {
    const action = selected();
    if (action === null || proposal.selectedRefusal() !== null) return;
    place(action);
  };
  const propose = (wall: string): void => {
    record(wall);
    if (tool() !== 'move') props.state.setTool(wall.endsWith('h') ? 'h' : 'v');
  };
  const refuse = (wall: string, reason: ReturnType<typeof wallRefusal>) => {
    cue('selection-cancelled');
    gameCues.play('refused');
    if (tool() === 'move') {
      cancel();
      props.state.setRefusal(wallMessage(game(), wall, reason));
    } else propose(wall);
  };
  const chooseWall = (wall: string) => {
    const reason = wallRefusal(game(), wall);
    if (reason !== null) refuse(wall, reason);
    else if (confirmWalls()) propose(wall);
    else place(wall);
  };
  return { activate, commit, chooseWall, confirmWalls };
}

export function createBoardSelection(props: BoardViewProps) {
  const gameCues = useGameCuePort();
  let lastDirect: string | null = null;
  const game = () => props.state.game();
  const tool = () => props.state.tool();
  const proposal = createWallProposal(props);
  const { previewAction, selected } = proposal;
  const legalMoves = quoridorLegalMoves.use();
  const targets = createMemo(() =>
    quoridorBoardCells(game(), tool(), props.interactive, {
      legalMoves: legalMoves(),
    })
  );
  const cells = createMemo(() => {
    const action = previewAction();
    if (!action) return targets();
    const reason = proposal.previewRefusal();
    const cells = withWallPreview(
      targets(),
      action,
      reason === null ? 'allowed' : 'refused',
      game().size
    );
    if (reason !== 'blocks-path') return cells;
    const blocked = blockedQuoridorPlayers(game(), action);
    return cells.map((cell) =>
      cell.player !== null && blocked.includes(cell.player)
        ? { ...cell, proposal: 'refused' as const }
        : cell
    );
  });
  const { activate, commit, chooseWall, confirmWalls } =
    createSelectionCommands(props, proposal);
  return {
    cells,
    ...proposal,
    setDirectPreview: (wall: string | null) => {
      if (wall !== null) {
        props.state.setRefusal('');
        if (wall !== lastDirect) gameCues.feel?.('select');
      }
      lastDirect = wall;
      proposal.setDirectPreview(wall);
    },
    message: () => boardMessage(props, proposal, confirmWalls()),
    refusal: () => {
      const wall = selected();
      const reason = proposal.selectedRefusal();
      if (wall !== null && reason !== null)
        return wallMessage(game(), wall, reason);
      return props.interactive ? props.state.refusal() : '';
    },
    activate,
    chooseWall,
    commit,
  };
}
