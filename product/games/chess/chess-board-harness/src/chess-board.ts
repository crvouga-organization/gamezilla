import { auditTree } from '@platform/a11y-shared/audit';
import { present } from '@platform/assert-shared/present';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import {
  directFaults,
  type SystemDefinition,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { Square } from '@product/chess-board-core-shared/types';
import { Chess, SQUARES } from 'chess.js';
import { annotationActions } from './annotation-actions';
import { appearanceActions } from './annotation-appearance';
import { beginArrowObservation } from './annotation-model';
import { annotationSetupActions } from './annotation-setup';
import { authorityActions } from './authority-actions';
import { prepareBlackPromotion } from './black-promotion-setup';
import type { BoardWorld } from './board-world';
import { createExampleApp } from './example-app';
import type { ExampleConfig } from './example-config';
import { interactionActions } from './interaction-actions';
import { keyboardActions } from './keyboard-actions';
import { lifecycleActions } from './lifecycle-actions';
import { prepareRapidCapture } from './motion-setup';
import { openingActions } from './opening-actions';
import { optionsActions } from './options-actions';
import { pairActions } from './pair-actions';
import { pairConformance } from './pair-conformance';
import { CAPTURE, INITIAL } from './positions';
import { premoveActions } from './premove-actions';
import { prepareTwoPremoves } from './premove-setup';
import { prepareFixedWidthPromotion } from './width-promotion-setup';
export const setupBoard = defineAction<BoardWorld, [ExampleConfig]>({
  name: 'setupBoard',
  sample: () => (rng) => [{ fen: rng.next() < 0.5 ? INITIAL : CAPTURE }],
  act: (w: BoardWorld, config: ExampleConfig) => {
    w.app.close();
    const earlierCompletion = w.app.motion.earlierCompletion;
    w.app = createExampleApp(w.session, config, earlierCompletion);
    w.auditedMarkups.clear();
  },
});
export const configureBoard = defineAction<
  BoardWorld,
  [Partial<ExampleConfig>]
>({
  name: 'configureBoard',
  enabled: (world: BoardWorld) => !world.app.closed(),
  sample: () => (rng) => [
    {
      orientation: rng.next() < 0.5 ? 'black' : 'white',
      interactive: rng.next() < 0.8,
    },
  ],
  act: (w: BoardWorld, config: Partial<ExampleConfig>) =>
    w.app.configure(config),
});
export const selectSquare = defineAction({
  name: 'selectSquare',
  enabled: (world: BoardWorld) => !world.app.closed(),
  sample: () => (rng) => [
    present(SQUARES[Math.floor(rng.next() * SQUARES.length)], 'a board square'),
  ],
  act: (w: BoardWorld, square: Square) => w.app.tap(square),
});
export const movePiece = defineAction<BoardWorld, [Square, Square, boolean?]>({
  name: 'movePiece',
  enabled: (world: BoardWorld) => !world.app.closed(),
  weight: 5,
  sample: ({ app }: BoardWorld) => {
    const moves = new Chess(app.probe().fen).moves({ verbose: true });
    return (rng) => {
      const move = moves[Math.floor(rng.next() * moves.length)];
      return [move?.from ?? 'e2', move?.to ?? 'e4', rng.next() < 0.25];
    };
  },
  act: (w: BoardWorld, from: Square, to: Square, keyboard = false) => {
    if (w.app.view().holding) {
      w.app.pointer('pointermove', to);
      w.app.pointer('pointerup', to);
      return;
    }
    if (w.app.probe().selected === from) {
      w.app.tap(to);
      return;
    }
    if (keyboard) {
      w.app.key(from);
      w.app.key(to);
    } else {
      w.app.tap(from);
      w.app.tap(to);
    }
  },
});
export const beginDrag = defineAction({
  name: 'beginDrag',
  pool: false,
  act: (w: BoardWorld, from: Square) => w.app.pointer('pointerdown', from),
});
export const cancelDrag = defineAction({
  name: 'cancelDrag',
  pool: false,
  act: (w: BoardWorld) => w.app.pointer('pointercancel', 'e4'),
});
export const reduceMotion = defineAction({
  name: 'reduceMotion',
  sample: () => (rng) => [rng.next() < 0.5],
  act: (w: BoardWorld, reduced: boolean) =>
    w.app.motion.setReducedMotion(reduced),
});
export const closeBoard = defineAction({
  name: 'closeBoard',
  pool: false,
  act: (w: BoardWorld) => w.app.close(),
});
export const setVisibility = defineAction({
  name: 'setVisibility',
  sample: () => (rng) => [rng.next() < 0.5],
  act: (w: BoardWorld, visible: boolean) => w.app.motion.setHidden(!visible),
});
export function dispatchViewBlur(view: Window): void {
  const EventCtor = eventConstructor(view);
  view.dispatchEvent(new EventCtor('blur'));
}

export const leaveActivity = defineAction({
  name: 'leaveActivity',
  pool: false,
  act: (w: BoardWorld) => {
    dispatchViewBlur(w.app.host.ownerDocument.defaultView ?? window);
  },
});
export const replacePosition = defineAction({
  name: 'replacePosition',
  pool: false,
  act: (w: BoardWorld, fen: string) =>
    w.app.configure({ fen, fenSyncKey: (w.app.config().fenSyncKey ?? 0) + 1 }),
});
const resizeBoard = defineAction({
  name: 'resizeBoard',
  enabled: (world: BoardWorld) => !world.app.closed(),
  act: (w: BoardWorld) =>
    w.app.configure({ size: w.app.config().size === 512 ? 320 : 512 }),
});
export const finishAnimation = defineAction({
  name: 'finishAnimation',
  act: (w: BoardWorld) => w.session.advanceTime(1000),
});
export const readBoard = (w: BoardWorld) => w.app.view();
export const readProbe = (w: BoardWorld) => w.app.probe();
export const readSquare = (w: BoardWorld, square: Square) =>
  w.app.square(square);
const boardSystem = defineSystem<BoardWorld>({
  name: 'chess-board',
  create(session) {
    return {
      session,
      app: createExampleApp(session),
      auditedMarkups: new Set(),
    };
  },
  runtimes: [
    defineRuntime({
      name: 'virtual',
      default: true,
      create: () => virtualTimeRuntime(),
    }),
  ],
  properties: [
    pairConformance,
    defineProperty({
      name: 'board-render-conformance',
      check(w) {
        if (w.app.closed()) return;
        const probe = w.app.probe();
        const visible = w.app.view();
        const expected = probe.pieces
          .map((p) => `${p.piece}@${p.square}`)
          .sort();
        if (JSON.stringify(visible.pieces) !== JSON.stringify(expected))
          throw new Error('Painted pieces diverged from the latest position');
        if (
          new Set(visible.pieces.map((p) => p.split('@')[1])).size !==
          visible.pieces.length
        )
          throw new Error('Duplicate visual square');
        const markup = w.app.host.outerHTML;
        if (!w.auditedMarkups.has(markup)) {
          const findings = auditTree(w.app.host);
          if (findings.length > 0)
            throw new Error(
              'Chessboard accessibility audit failed: ' +
                JSON.stringify(findings)
            );
          w.auditedMarkups.add(markup);
        }
      },
    }),
  ],
  actions: [
    ...interactionActions,
    ...keyboardActions,
    ...lifecycleActions,
    ...authorityActions,
    ...annotationActions,
    ...appearanceActions,
    ...annotationSetupActions,
    ...optionsActions,
    ...openingActions,
    ...pairActions,
    ...premoveActions,
    beginArrowObservation,
    prepareBlackPromotion,
    prepareFixedWidthPromotion,
    prepareRapidCapture,
    prepareTwoPremoves,
    setupBoard,
    configureBoard,
    selectSquare,
    movePiece,
    beginDrag,
    cancelDrag,
    reduceMotion,
    closeBoard,
    setVisibility,
    leaveActivity,
    replacePosition,
    resizeBoard,
    finishAnimation,
  ],
});
export const readSlides = (w: BoardWorld) => w.app.motion.slides();

export const CHESS_BOARD: SystemDefinition<BoardWorld> = {
  id: 'games/chess/board',
  title: 'Chessboard input, presentation and independent boards',
  domain: 'ui',
  sources: [
    'product/games/chess/chess-board-client',
    'product/games/chess/chess-board-shared',
    'product/games/chess/chess-board-core-shared',
  ],
  mechanisms: ['invariant', 'differential', 'fault-injection'],
  watchFaults: directFaults(({ app }: BoardWorld) => {
    const board = app.closed() ? null : app.probe();
    const offered =
      board !== null &&
      board.lastMove !== null &&
      board.fen !== app.config().fen;
    return {
      finishEarlierAnimation: {
        choices: app.motion.hasEarlierCompletion(),
        evidence: app.motion.earlierCompletion.callback,
      },
      refuseOfferedMove: { choices: offered, evidence: offered },
    };
  }),
  faults: {
    finishEarlierAnimation: {
      fault: 'lifecycle-race',
      level: 'ordinary',
      boundary: 'animation completion to chessboard',
      contract:
        'A cancelled animation can deliver its completion after a replacement.',
    },
    refuseOfferedMove: {
      fault: 'failed-request',
      level: 'ordinary',
      boundary: 'activity to chessboard',
      contract:
        'The activity can refuse a local move and restore the starting position.',
    },
  },
  simulation:
    'The Solid component runs in a DOM with virtual time, supplied layout measurements, recorded sound and simulated animations. Browser layout and compositor timing have separate contracts.',
  system: boardSystem,
  invariants: [
    {
      id: 'chess-board.motion-settles',
      contract:
        'After the last input, animation finishes without leaving a captured piece, changing the position or emitting a move.',
      domain: 'ui',
      guarantee: 'quiescent',
      scope: 'the latest mounted board after one second of virtual time',
      timing: 'settled',
      severity: 'high',
      trust: 'proven',
      needs: ['virtualTime'],
      basis: 'product/games/chess/specs/board-motion.feature',
      evidence:
        'unfinished arrivals, capture remnant, position and move count after animation',
      check: async ({ surface: { app, session }, run }) => {
        if (app.closed()) return;
        const position = app.probe().fen;
        const moves = app.moveDetails().length;
        if (session.scheduler.underlying.futureDelays(1000).length > 0)
          await run.advanceTime(1000);
        const { active, ghost } = app.view();
        const final = app.probe().fen;
        const emitted = app.moveDetails().length - moves;
        if (active || ghost || final !== position || emitted !== 0)
          throw new BrokenContract(
            'the latest position did not settle',
            JSON.stringify({ active, ghost, position, final, emitted })
          );
      },
    },
    {
      id: 'chess-board.superseded-arrivals',
      contract:
        'A cancelled animation cannot change the current board, finish a newer arrival or emit a move.',
      domain: 'ui',
      guarantee: 'safety',
      scope: 'the board receiving a late animation callback',
      timing: 'step',
      severity: 'high',
      trust: 'proven',
      needs: [],
      basis: 'product/games/chess/specs/board-motion.feature',
      evidence:
        'the mounted board, position, active arrivals and moves before and after the callback',
      check: ({ surface }) => {
        if (surface.changedByEarlierArrival !== undefined)
          throw new BrokenContract(
            'an earlier animation changed the board',
            surface.changedByEarlierArrival
          );
      },
    },
    {
      id: 'chess-board.refusal-restores-position',
      contract:
        'When the activity refuses a move, the board returns to the supplied starting position without a last move.',
      domain: 'ui',
      guarantee: 'recovery',
      scope: 'the board after a move refusal',
      timing: 'step',
      severity: 'high',
      trust: 'proven',
      needs: [],
      basis: 'product/games/chess/specs/board-authority.feature',
      evidence: 'the displayed position and last move',
      check: ({ surface, timeline }) => {
        if (timeline.at(-1)?.action !== 'refuseOfferedMove') return;
        const { fen, lastMove } = surface.app.probe();
        if (fen !== INITIAL || lastMove !== null)
          throw new BrokenContract(
            'a refused move stayed on the board',
            JSON.stringify({ fen, lastMove })
          );
      },
    },
    {
      id: 'chess-board.paint',
      property: 'board-render-conformance',
      contract:
        'Each position paints the pieces exactly once on distinct squares and passes the accessibility audit.',
      domain: 'ui',
      guarantee: 'safety',
      scope: 'the mounted board',
      timing: 'step',
      severity: 'high',
      trust: 'proven',
      needs: [],
      basis: 'product/games/chess/specs/board-accessibility.feature',
      evidence:
        'the current position, painted squares and accessibility violations',
    },
    {
      id: 'chess-board.independence',
      property: pairConformance.name,
      contract:
        'Each separate board displays all 64 squares and only its own pieces until it closes and detaches.',
      domain: 'ui',
      guarantee: 'safety',
      scope: 'both boards in a two-board activity',
      timing: 'step',
      severity: 'high',
      trust: 'proven',
      needs: [],
      basis: 'product/games/chess/specs/board-independence.feature',
      evidence:
        'the pieces derived from each position, DOM squares and attached board roots',
    },
  ],
  observe: ({ app }) => {
    if (app.closed()) return { closed: true };
    const { fen, turn, status, selected, interactive, promotion } = app.probe();
    return {
      fen,
      turn,
      status,
      selected,
      interactive,
      promotion,
      moves: app.moveDetails().length,
    };
  },
  elapse: { minMs: 1, maxMs: 1000 },
  maxSteps: 12,
};

export const CHESS_BOARD_TARGET = systemTarget(CHESS_BOARD);

export function openBoard(target = CHESS_BOARD_TARGET) {
  return target.open({
    seed: 424242,
    fidelity: 'in-process',
    input: null,
    network: null,
    decisions: null,
  });
}
