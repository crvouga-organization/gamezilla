import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { createMessageRouter } from '@platform/message-shared/router';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';

import type { GameCommandContext, GameDefinition, HeldGame } from './game';
import { CLASSROOM_SCREEN } from './game-screens';

export type SelectedGameId = string | null;

function readSelectedGameId(value: unknown): SelectedGameId {
  if (value === null) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export const GAME_HOME_SCREEN = 'choices';

const SCREEN_KEY = /^[a-z][a-z0-9-]{0,63}$/;

function isGameScreenKey(value: unknown): value is string {
  return typeof value === 'string' && SCREEN_KEY.test(value);
}

function readGameScreen(value: unknown): string {
  return isGameScreenKey(value) ? value : GAME_HOME_SCREEN;
}

const gamesRoomNs = createAttrNamespace('games');

export const GamesRoomAttr = {
  selected: gamesRoomNs.textOrNull('selected', readSelectedGameId),
  screen: gamesRoomNs.text('screen', readGameScreen),
} as const;

function validateSelectGamePayload(
  payload: unknown
): payload is { game: SelectedGameId; screen?: string | undefined } {
  if (!isPlainRecord(payload)) return false;
  if (!('game' in payload)) return false;
  const game = payload['game'];
  if (game !== null && (typeof game !== 'string' || game.trim().length === 0))
    return false;
  if ('screen' in payload && payload['screen'] !== undefined) {
    return isGameScreenKey(payload['screen']);
  }
  return true;
}

function validateGameSelectedPayload(
  payload: unknown
): payload is { game: SelectedGameId } {
  if (!isPlainRecord(payload)) return false;
  if (!('game' in payload)) return false;
  const game = payload['game'];
  return game === null || (typeof game === 'string' && game.trim().length > 0);
}

function validateShowGameScreenPayload(
  payload: unknown
): payload is { screen: string } {
  return isPlainRecord(payload) && isGameScreenKey(payload['screen']);
}

export const gamesCmdNs = createMessageNamespace('games-cmd');
export const SelectGame = gamesCmdNs('select-game', validateSelectGamePayload);
export const ShowGameScreen = gamesCmdNs(
  'show-screen',
  validateShowGameScreenPayload
);

export const gamesEvtNs = createMessageNamespace('games-evt');
export const GameSelected = gamesEvtNs('selected', validateGameSelectedPayload);
export const GameScreenShown = gamesEvtNs(
  'screen-shown',
  validateShowGameScreenPayload
);

const SPACE_HELD_REASON = 'the space stays on the game under way';

export function heldGame(
  modules: readonly GameDefinition[],
  state: RoomState
): HeldGame | null {
  for (const module of modules) {
    const held = module.holdsSpace?.(state) ?? null;
    if (held !== null) return held;
  }
  return null;
}

function refuseHeld(): HandleResult {
  return {
    ok: false,
    error: { type: ROOM_ERROR_TYPE.conflict, reason: SPACE_HELD_REASON },
  };
}

function showHeld(game: string, screen: string): HandleResult {
  return {
    ok: true,
    events: [GameSelected({ game }), GameScreenShown({ screen })],
  };
}

function staysOnFamilyScreen(
  families: ReadonlyMap<string, string>,
  state: RoomState,
  game: SelectedGameId
): boolean {
  const previous = GamesRoomAttr.selected.from(state);
  return (
    GamesRoomAttr.screen.from(state) !== CLASSROOM_SCREEN &&
    previous !== null &&
    game !== null &&
    previous !== game &&
    families.get(game) === families.get(previous)
  );
}

type GameSelection = {
  readonly game: SelectedGameId;
  readonly screen?: string | undefined;
};

function handleHeldSelection(
  held: HeldGame,
  state: RoomState,
  selection: GameSelection
): HandleResult | null {
  const { game, screen } = selection;
  if (screen !== undefined && screen !== held.screen) return refuseHeld();
  if (game !== GamesRoomAttr.selected.from(state)) {
    return game !== null && game === held.game
      ? showHeld(game, held.screen)
      : refuseHeld();
  }
  return null;
}

function selectRegisteredGame(
  families: ReadonlyMap<string, string>,
  modules: readonly GameDefinition[],
  state: RoomState,
  selection: GameSelection
): HandleResult {
  const { game, screen } = selection;
  const held = heldGame(modules, state);
  const blocked =
    held === null ? null : handleHeldSelection(held, state, selection);
  if (blocked !== null) return blocked;
  if (game !== null && !families.has(game))
    return { ok: true, events: [GameSelected({ game: null })] };
  const selected = GameSelected({ game });
  if (screen !== undefined) {
    return { ok: true, events: [selected, GameScreenShown({ screen })] };
  }
  const events = staysOnFamilyScreen(families, state, game)
    ? [selected, GameScreenShown({ screen: GamesRoomAttr.screen.from(state) })]
    : [selected];
  return { ok: true, events };
}

function leadGameScreen(
  modules: readonly GameDefinition[],
  state: RoomState,
  screen: string
): HandleResult {
  const held = heldGame(modules, state);
  if (held !== null && screen !== held.screen) return refuseHeld();
  return { ok: true, events: [GameScreenShown({ screen })] };
}

export function createGamesCommandRouter(
  games: readonly GameDefinition[],
  modules: readonly GameDefinition[] = games
) {
  const families = new Map(
    games.map((g) => [g.id, g.registration?.rules.family ?? g.id])
  );
  return createMessageRouter<RoomState, GameCommandContext, HandleResult>(
    gamesCmdNs
  )
    .on(SelectGame, (state, _identity, cmd) =>
      selectRegisteredGame(families, modules, state, cmd.payload)
    )
    .on(ShowGameScreen, (state, _ctx, cmd) =>
      leadGameScreen(modules, state, cmd.payload.screen)
    );
}

export function createGamesEventReducer() {
  return createMessageRouter<RoomState, void, RoomState>(gamesEvtNs)
    .on(GameSelected, (state, _identity, event) => {
      const previous = GamesRoomAttr.selected.from(state);
      const next = event.payload.game;
      let result: RoomState = { ...state, ...GamesRoomAttr.selected(next) };
      if (previous !== null && previous !== next)
        result = {
          ...result,
          ...GamesRoomAttr.screen(GAME_HOME_SCREEN),
          ...ClassroomBoard(null),
        };
      return result;
    })
    .on(GameScreenShown, (state, _identity, event) => ({
      ...state,
      ...GamesRoomAttr.screen(event.payload.screen),
      ...ClassroomBoard(null),
    }));
}

export { CLASSROOM_SCREEN };

const key = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value);

const text = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length <= limit;

const boundedText = (value: unknown, limit: number): value is string =>
  text(value, limit) && value.length > 0;

export type LessonAttempt = {
  readonly lesson: string;
  readonly run: string;
  readonly moves: readonly string[];
  readonly retries: number;
  readonly refused: boolean;
  readonly wrongAction: string | null;
  readonly hint: boolean;
  readonly focus: string | null;
};

export type LessonChange =
  | { readonly kind: 'move'; readonly action: string }
  | { readonly kind: 'focus'; readonly focus: string | null }
  | { readonly kind: 'refused'; readonly action?: string | undefined }
  | { readonly kind: 'hint' };

export function startLesson(lesson: string, run: string): LessonAttempt {
  return {
    lesson,
    run,
    moves: [],
    retries: 0,
    refused: false,
    wrongAction: null,
    hint: false,
    focus: null,
  };
}

export function applyLessonChange(
  attempt: LessonAttempt,
  change: LessonChange
): LessonAttempt {
  switch (change.kind) {
    case 'move':
      return {
        ...attempt,
        moves: [...attempt.moves, change.action],
        refused: false,
        wrongAction: null,
        focus: null,
      };
    case 'refused':
      return {
        ...attempt,
        retries: attempt.retries + 1,
        refused: true,
        wrongAction: change.action ?? null,
        focus: null,
      };
    case 'hint':
      return { ...attempt, hint: true };
    case 'focus':
      return { ...attempt, focus: change.focus };
  }
}

function isChange(v: unknown): v is LessonChange {
  if (!isPlainRecord(v)) return false;
  switch (v['kind']) {
    case 'move':
      return boundedText(v['action'], 8192);
    case 'focus':
      return v['focus'] === null || boundedText(v['focus'], 64);
    case 'refused':
      return v['action'] === undefined || text(v['action'], 8192);
    case 'hint':
      return true;
    default:
      return false;
  }
}

function boundedList(
  value: unknown,
  limit: number,
  itemLimit: number
): boolean {
  return (
    Array.isArray(value) &&
    value.length <= limit &&
    value.every((item) => boundedText(item, itemLimit))
  );
}

function safeCount(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function optionalText(value: unknown, limit: number): boolean {
  return value === undefined || value === null || text(value, limit);
}

function isAttempt(v: unknown): v is LessonAttempt {
  return (
    isPlainRecord(v) &&
    key(v['lesson']) &&
    boundedText(v['run'], 128) &&
    boundedList(v['moves'], 256, 8192) &&
    safeCount(v['retries']) &&
    typeof v['refused'] === 'boolean' &&
    optionalText(v['wrongAction'], 8192) &&
    typeof v['hint'] === 'boolean' &&
    (v['focus'] === null || boundedText(v['focus'], 64))
  );
}

const ns = createAttrNamespace('classroom');
export const ClassroomBoard = ns.jsonOrNull('board', (v) =>
  isAttempt(v) ? { ...v, wrongAction: v.wrongAction ?? null } : null
);

type Choose = { game: string; lesson: string | null; run: string | null };
type Change = {
  game: string;
  run: string;
  after: number;
  change: LessonChange;
};
const commands = createMessageNamespace('classroom-cmd');
const events = createMessageNamespace('classroom-evt');

export const ChooseLesson = commands(
  'choose',
  (v): v is Choose =>
    isPlainRecord(v) &&
    key(v['game']) &&
    (v['lesson'] === null || key(v['lesson'])) &&
    (v['run'] === null || boundedText(v['run'], 128))
);

export const ChangeLesson = commands(
  'change',
  (v): v is Change =>
    isPlainRecord(v) &&
    key(v['game']) &&
    boundedText(v['run'], 128) &&
    Number.isSafeInteger(v['after']) &&
    isChange(v['change'])
);

const Presented = events(
  'presented',
  (v): v is { board: LessonAttempt | null } =>
    isPlainRecord(v) && (v['board'] === null || isAttempt(v['board']))
);

export function classroomCommands(
  selected: (state: RoomState) => string | null
) {
  const stale: HandleResult = {
    ok: false,
    error: {
      type: ROOM_ERROR_TYPE.conflict,
      reason: 'the classroom has moved on',
    },
  };
  const router = createMessageRouter<
    RoomState,
    GameCommandContext,
    HandleResult
  >(commands)
    .on(ChooseLesson, (state, ctx, { payload }) => {
      const active = ClassroomBoard.from(state);
      if (
        selected(state) !== payload.game ||
        (active?.run ?? null) !== payload.run
      )
        return stale;
      const board =
        payload.lesson === null
          ? null
          : startLesson(payload.lesson, ctx.commandId);
      return { ok: true, events: [Presented({ board })] };
    })
    .on(ChangeLesson, (state, _ctx, { payload }) => {
      const active = ClassroomBoard.from(state);
      if (
        !active ||
        selected(state) !== payload.game ||
        active.run !== payload.run ||
        active.moves.length !== payload.after
      )
        return stale;
      if (payload.change.kind === 'move' && active.moves.length >= 256)
        return stale;
      return {
        ok: true,
        events: [
          Presented({ board: applyLessonChange(active, payload.change) }),
        ],
      };
    });
  return { namespace: commands, router };
}

export const classroomEvents = {
  namespace: events,
  router: createMessageRouter<RoomState, void, RoomState>(events).on(
    Presented,
    (state, _ctx, { payload }) => ({
      ...state,
      ...ClassroomBoard(payload.board),
    })
  ),
};
