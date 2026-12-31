import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { DecideMultiplayerGame } from '@product/game-matchmaking-shared/match-intent';
import type { MatchRoomGame } from '@product/game-matchmaking-shared/match-room';
import {
  MATCH_GAME_KEY,
  MultiplayerGameChanged,
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { acceptMultiplayerRematchMutation } from '@product/game-matchmaking-shared/multiplayer-rematch';
import { accountOf } from '../src/account';
import { choiceNamed } from '../src/choices';
import { timeUpAtMs } from '../src/clock-rules';
import { INVARIANT } from '../src/doubts';
import type { MatchParts } from '../src/parts';
import { PRODUCTION_PARTS } from '../src/parts';
import { spaceOf } from '../src/people';
import { MATCH_GATHERINGS, MATCHES, matchTarget } from '../src/targets';
import type { RoomCommand } from './faulty-parts';
import {
  afterCommands,
  afterDeliveries,
  duringDeliveries,
  roomsHearing,
  roomsKeepingAlarms,
  roomsMaking,
  roomsWithoutAnswer,
  running,
  sendingToRooms,
  withDeliveryThatFails,
  withoutDeliveries,
  withoutTakingOverResults,
} from './faulty-parts';

const FORMING = ['chess.form-opponent-match', 'chess.retry-opponent-match'];
const SEARCHING = ['findChessOpponent', 'findNewChessOpponent'];

function otherOf(game: MatchRoomGame, person: string): string {
  return game.white_id === person ? game.black_id : game.white_id;
}

function swallowing(code: string): (error: unknown) => void {
  return (error) => {
    if (!(error instanceof MutationError) || error.code !== code) throw error;
  };
}

const resignsForTheOther = roomsHearing((command, game) => {
  const { payload } = command;
  if (!DecideMultiplayerGame.is(payload)) return command;
  const intent = payload.payload;
  return intent.kind === 'resign'
    ? {
        ...command,
        payload: DecideMultiplayerGame({
          ...intent,
          actorId: otherOf(game, intent.actorId),
        }),
      }
    : command;
});

const playsOnAnyBoard = roomsHearing((command, { revision }) => {
  const { payload } = command;
  if (SubmitMatchMove.is(payload))
    return {
      ...command,
      payload: SubmitMatchMove({ ...payload.payload, revision }),
    };
  if (!DecideMultiplayerGame.is(payload)) return command;
  const intent = payload.payload;
  return intent.kind === 'move'
    ? { ...command, payload: DecideMultiplayerGame({ ...intent, revision }) }
    : command;
});

const keepsTheTurn = roomsMaking((after, before) =>
  after.revision > before.revision && after.outcome === 'ongoing'
    ? { ...after, turn: before.turn }
    : after
);

const thinksForFree = roomsMaking((after, before) =>
  after.revision > before.revision
    ? { ...after, white_ms: before.white_ms, black_ms: before.black_ms }
    : after
);

const looksAwayFromTheClock = roomsHearing((command, game) => {
  const account = accountOf(game);
  const upAtMs = timeUpAtMs(account, choiceNamed(account.choice).clock);
  return upAtMs === null
    ? command
    : { ...command, ts: Math.min(command.ts, upAtMs - 1) };
});

const countsTwoOffersAsAgreement = roomsHearing((command, game) => {
  const { payload } = command;
  if (!DecideMultiplayerGame.is(payload)) return command;
  const intent = payload.payload;
  return intent.kind === 'offer-draw' && game.draw_offer_by === intent.actorId
    ? {
        ...command,
        payload: DecideMultiplayerGame({
          ...intent,
          kind: 'accept-draw',
          actorId: otherOf(game, intent.actorId),
        }),
      }
    : command;
});

const isSilentAboutASecondOffer = roomsWithoutAnswer(
  ({ payload }, { draw_offer_by }) =>
    DecideMultiplayerGame.is(payload) &&
    payload.payload.kind === 'offer-draw' &&
    payload.payload.actorId === draw_offer_by
);

const beginsBeforeEverybodyChose = afterCommands(
  ['chooseMultiplayerSetup'],
  ({ tx }, { gameId }) =>
    tx.run(sql`
      UPDATE chess_multiplayer_games SET setup_ready = ${'white,black'}
       WHERE id = ${String(gameId)}`)
);

const confirmsWhatItRefused = running(
  ['declineMultiplayerDraw'],
  (run) => (ctx, args) =>
    run(ctx, args).catch(swallowing('CHESS_NO_DRAW_OFFER'))
);

const neverSaysThatAGameIsOverForGood = sendingToRooms(
  (rooms) => (topic, id, payload) => rooms.send(topic, id, payload)
);

const recordsItsOwnClock = sendingToRooms(
  (rooms) => async (topic, id, payload, options) => {
    const before = matchRoomGame(await rooms.read(topic));
    const receipt = await rooms.send(topic, id, payload, options);
    const game = receipt.ok ? matchRoomGame(receipt.state) : null;
    if (!receipt.ok || game === null || before === null) return receipt;
    const { clock_at_ms } = before;
    return {
      ...receipt,
      state: { ...receipt.state, [MATCH_GAME_KEY]: { ...game, clock_at_ms } },
    };
  }
);

const believesOldNews = roomsMaking(
  (after, _before, { payload }: RoomCommand) =>
    MultiplayerGameChanged.is(payload) ? payload.payload : after
);

const startsARematchAlone = running(
  ['offerMultiplayerRematch'],
  (run) => async (ctx, args) => {
    await run(ctx, args);
    const gameId = String(args['gameId']);
    const [game] = await ctx.tx.query(sql<MatchRoomGame>`
      SELECT * FROM chess_multiplayer_games WHERE id = ${gameId}`);
    if (game === undefined || !game.rematch_offer_by) return;
    const { seats } = accountOf(game);
    for (const actorId of seats.filter((seat) => seat !== ctx.env.actorId))
      await acceptMultiplayerRematchMutation.run(
        { ...ctx, env: { ...ctx.env, actorId, accountId: actorId } },
        { gameId, spaceId: spaceOf(actorId), requestId: `${gameId}-too` }
      );
  }
);

const beginsASecondEarly = duringDeliveries(FORMING, (ctx) => ({
  ...ctx,
  clock: { ...ctx.clock, now: () => ctx.clock.now() - 1_000 },
}));

const pairsTwice: MatchParts = {
  ...PRODUCTION_PARTS,
  services: (rooms, games) =>
    afterDeliveries(FORMING, async ({ tx, clock }) => {
      const begun = await tx.query(sql<MultiplayerGame>`
        SELECT * FROM chess_multiplayer_games
         WHERE revision = 0 AND rematch_of IS NULL AND outcome = ${'ongoing'}
           AND created_at = ${new Date(clock.now()).toISOString()}`);
      const [game] = begun;
      if (game === undefined || begun.length > 1) return;
      const { id, white_id, black_id } = game;
      const dupId = `${id}-again`;
      const iso = new Date(clock.now()).toISOString();
      await tx.run(sql`INSERT INTO chess_multiplayer_games
        (id, match_id, white_id, black_id, red_id, blue_id, fen, pgn, turn_times, revision, turn, outcome, winners, reason,
          time_control, white_ms, black_ms, red_ms, blue_ms, clock_at_ms, paused_at_ms, draw_offer_by, rematch_offer_by,
          draw_votes, rematch_votes, rematch_of, white_rating, black_rating, red_rating, blue_rating,
          white_rating_diff, black_rating_diff, red_rating_diff, blue_rating_diff, setup_ready,
          turn_due_ms, turn_due_revision, stand_ins, seat_changes, stakes, created_at, updated_at, deleted_at)
        SELECT ${dupId}, ${dupId}, white_id, black_id, red_id, blue_id, fen, pgn, turn_times, revision, turn, outcome, winners, reason,
          time_control, white_ms, black_ms, red_ms, blue_ms, clock_at_ms, paused_at_ms, draw_offer_by, rematch_offer_by,
          draw_votes, rematch_votes, rematch_of, white_rating, black_rating, red_rating, blue_rating,
          white_rating_diff, black_rating_diff, red_rating_diff, blue_rating_diff, setup_ready,
          turn_due_ms, turn_due_revision, stand_ins, seat_changes, stakes, ${iso}, ${iso}, ${null}
        FROM chess_multiplayer_games WHERE id = ${id}`);
      await tx.run(sql`UPDATE chess_multiplayer_players
        SET game_id = ${dupId}, updated_at = ${iso}
        WHERE id IN (${white_id}, ${black_id})`);
    }).services(rooms, games),
};

const waitsAMinuteTooLong = afterCommands(SEARCHING, ({ tx, env }) =>
  tx.run(sql`
    UPDATE matchmaking_waiting SET joined_at = joined_at - 60000
     WHERE owner_id = ${env.actorId} AND ended_at IS NULL`)
);

function saysWhoBegan(row: unknown): boolean {
  return typeof row === 'object' && row !== null && 'balance' in row;
}

const forgetsWhoBeganBefore = duringDeliveries(FORMING, ({ tx, ...ctx }) => ({
  ...ctx,
  tx: {
    run: (statement) => tx.run(statement),
    query: async (statement) =>
      (await tx.query(statement)).filter((row) => !saysWhoBegan(row)),
  },
}));

const forgetsWhatWasWithdrawn = running(
  ['stopFindingChessOpponent'],
  (run) =>
    (ctx, { pendingFind, ...args }) =>
      run(ctx, args).catch(
        pendingFind === undefined
          ? (error: unknown) => {
              throw error;
            }
          : swallowing('CHESS_NO_SEARCH')
      )
);

const ratesTwice = afterCommands(['resignMultiplayer'], ({ tx }) =>
  tx.run(sql`UPDATE chess_multiplayer_ratings SET games = games + 1`)
);

const tellsWinnersTheyLost = afterDeliveries(
  ['chess.multiplayer-notices'],
  ({ tx }) =>
    tx.run(sql`
      UPDATE notifications SET payload = REPLACE(payload, ${'"won"'}, ${'"lost"'})
       WHERE source_type = ${'multiplayer-result'}`)
);

const showsOnlyTheRecord: MatchParts = {
  ...PRODUCTION_PARTS,
  client: { ...PRODUCTION_PARTS.client, shown: (recorded) => recorded },
};

const leavesTheResultInTheRoom = withoutTakingOverResults(
  'chess.settle-multiplayer-deadline'
);

const acceptsEverythingOnce = sendingToRooms((rooms) => {
  const known = new Set<string>();
  return async (topic, id, payload) => {
    if (known.has(id)) throw new Error('the room knows this message');
    known.add(id);
    return rooms.send(topic, id, payload);
  };
});

const agreesWithHalfOfTheGroup = roomsMaking((after) => {
  const { drawBy, seats, ending } = accountOf(after);
  return ending === null && drawBy.length * 2 >= seats.length
    ? { ...after, outcome: 'draw', reason: 'agreement' }
    : after;
});

const skipsSomebody = roomsMaking((after, before) => {
  const { ending, mover, seats, version } = accountOf(after);
  const place = seats.indexOf(mover);
  const next = place < 0 ? undefined : [...seats, ...seats][place + 1];
  return ending === null && next !== undefined && version > before.revision
    ? { ...after, turn: next }
    : after;
});

const forgetsWhoLeft = afterDeliveries(
  ['chess.settle-multiplayer-deadline'],
  ({ tx }) =>
    tx.run(sql`
      UPDATE chess_multiplayer_games SET stand_ins = ${null}
       WHERE outcome = ${'ongoing'} AND stand_ins IS NOT NULL`)
);

type Fault = readonly [
  name: string,
  breaks: keyof typeof INVARIANT,
  parts: MatchParts,
];

function defectsIn(
  gathering: keyof typeof MATCH_GATHERINGS,
  faults: readonly Fault[]
): readonly KnownDefect[] {
  return faults.map(([name, breaks, parts]) => ({
    name,
    breaks: INVARIANT[breaks],
    faulty: matchTarget(MATCH_GATHERINGS[gathering], parts),
    correct: MATCHES[gathering],
  }));
}

export const PLAY_DEFECTS = defectsIn('pairs', [
  ['a room that plays a move on any board', 'movesStay', playsOnAnyBoard],
  ['a turn that stays with whoever moved', 'turns', keepsTheTurn],
  ['a move that costs no thinking time', 'thinking', thinksForFree],
  ['a room that looks away from the clock', 'flag', looksAwayFromTheClock],
  ['a setup that makes everybody ready', 'setups', beginsBeforeEverybodyChose],
]);

export const ENDING_DEFECTS = defectsIn('pairs', [
  [
    'a resignation that counts for the other person',
    'oneResult',
    resignsForTheOther,
  ],
  [
    'a second offer that counts as agreement',
    'draws',
    countsTwoOffersAsAgreement,
  ],
  [
    'a clock that nobody watches',
    'endsByItself',
    withoutDeliveries('chess.settle-multiplayer-deadline'),
  ],
  ['a refusal that nobody is told', 'answers', confirmsWhatItRefused],
  [
    'a room that fails when a message arrives again',
    'alwaysAnswered',
    acceptsEverythingOnce,
  ],
]);

export const RECORD_DEFECTS = defectsIn('pairs', [
  ['a record that keeps its own clock', 'record', recordsItsOwnClock],
  ['a room that believes old news', 'oldNews', believesOldNews],
  [
    'a room without an answer to a second draw offer',
    'rooms',
    isSilentAboutASecondOffer,
  ],
  ['a screen that only shows the record', 'shownAlike', showsOnlyTheRecord],
  [
    'a result that stays in its room',
    'recordCatchesUp',
    leavesTheResultInTheRoom,
  ],
]);

export const SEARCH_DEFECTS = [
  ...defectsIn('pairs', [
    [
      'a matched game that begins a second early',
      'beginnings',
      beginsASecondEarly,
    ],
    ['a pairing that makes two games', 'oneGame', pairsTwice],
    ['a search that counts a minute too much', 'range', waitsAMinuteTooLong],
    [
      'a pairing that forgets who had the first side',
      'sides',
      forgetsWhoBeganBefore,
    ],
    ['a withdrawal that is forgotten', 'searchEnds', forgetsWhatWasWithdrawn],
    ['a search that nobody looks at', 'paired', withoutDeliveries(...FORMING)],
  ]),
  ...defectsIn('search', [
    [
      'one seat receives another match',
      'assignment',
      afterDeliveries(FORMING, ({ tx }) =>
        tx.run(sql`
          UPDATE chess_opponent_searches SET match_id = ${'wrong-match'}
           WHERE standing = ${'matched'} AND owner_id = ${'ann'}`)
      ),
    ],
    [
      'a match answers a different search',
      'assignment',
      afterDeliveries(FORMING, ({ tx }) =>
        tx.run(sql`
          UPDATE chess_opponent_searches SET search_id = ${'wrong-search'}
           WHERE standing = ${'matched'} AND owner_id = ${'ann'}`)
      ),
    ],
  ]),
];

export const LATER_DEFECTS = defectsIn('pairs', [
  ['a rematch that one person starts alone', 'rematches', startsARematchAlone],
  ['a result that is rated twice', 'ratings', ratesTwice],
  [
    'a result notice that tells winners they lost',
    'notices',
    tellsWinnersTheyLost,
  ],
  [
    'a daily game without notices',
    'noticesArrive',
    withoutDeliveries('chess.multiplayer-notices'),
  ],
  [
    'a room that keeps its alarm after the game',
    'roomRests',
    roomsKeepingAlarms(),
  ],
  [
    'a room that keeps a game that is over',
    'roomEmpties',
    neverSaysThatAGameIsOverForGood,
  ],
  [
    'a delivery that fails again and again',
    'outboxEmpty',
    withDeliveryThatFails('chess.multiplayer-notices'),
  ],
]);

export const GROUP_DEFECTS = defectsIn('groups', [
  ['a draw that half of a group agrees on', 'draws', agreesWithHalfOfTheGroup],
  ['a turn that skips somebody', 'turns', skipsSomebody],
  ['a missed turn after which nobody has left', 'seats', forgetsWhoLeft],
  [
    'a group rematch that one person starts alone',
    'rematches',
    startsARematchAlone,
  ],
]);

export const MATCH_DEFECTS: readonly KnownDefect[] = [
  ...PLAY_DEFECTS,
  ...ENDING_DEFECTS,
  ...RECORD_DEFECTS,
  ...SEARCH_DEFECTS,
  ...LATER_DEFECTS,
  ...GROUP_DEFECTS,
];
