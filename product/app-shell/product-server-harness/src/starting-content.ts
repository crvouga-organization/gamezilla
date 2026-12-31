import { present } from '@platform/assert-shared/present';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { loadBootGamePlugins } from '@product/app-shell-shared/boot-game-plugins';
import type { Row } from '@product/command-contents-harness/database';
import { markOf } from './recipes';
import { LEAVING } from './rights';
import { LEAVING_MEMBER } from './surroundings';

export type Desk = {
  readonly send: (
    device: string,
    command: string,
    args: JsonValue
  ) => Promise<void>;
  readonly upload: (device: string, text: string) => Promise<void>;
  readonly background: () => Promise<void>;
  readonly wait: (ms: number) => Promise<void>;
  readonly write: (statement: Sql) => Promise<void>;
  readonly find: (table: string, isIt: (row: Row) => boolean) => Row;
  readonly id: () => string;
  readonly memberOf: (person: string) => string;
  readonly deviceOf: (device: string) => string;
  readonly isoIn: (ms: number) => string;
};

export const FORMER = 'dora';

const HOUR_MS = 3_600_000;
const NAMES_CAN_CHANGE_AFTER_MS = 25 * HOUR_MS;
const ERASED_AFTER_MS = 31 * 24 * HOUR_MS;
const EARLIER_MATCHES = [
  [
    ['ada', 'ben'],
    ['cleo', 'moderator'],
  ],
  [
    ['ada', 'cleo'],
    ['ben', 'moderator'],
  ],
  [
    ['ada', 'moderator'],
    ['ben', 'cleo'],
  ],
  [
    ['ada', 'ben'],
    ['cleo', 'moderator'],
  ],
] as const;
export const PREPARED_BEFORE_MS =
  NAMES_CAN_CHANGE_AFTER_MS +
  EARLIER_MATCHES.length * HOUR_MS +
  ERASED_AFTER_MS +
  HOUR_MS;
const SLOW_CHESS = '3d';
const SLOW_BATTLESHIP = 'battleship/3d';
const CHESS_POSITION =
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const SPACES = {
  ada: 'space-of-ada',
  ben: 'space-of-ben',
  cleo: 'space-of-cleo',
  dora: 'space-of-dora',
  moderator: 'space-of-the-moderator',
  guest: 'space-of-guest',
  visitor: 'space-of-visitor',
} as const;
type Host = keyof typeof SPACES;

async function introduce(desk: Desk): Promise<void> {
  const { send } = desk;
  for (const person of [FORMER, 'ada', 'ben', 'cleo', 'moderator']) {
    await send(person, 'ensureProfile', {});
    await send(person, 'claimUsername', { username: markOf(person) });
    await send(person, 'updateProfileDetails', {
      city: `Home of ${markOf(person)}`,
    });
  }
  for (const guest of ['guest', 'visitor'])
    await send(guest, 'ensureProfile', {});
}

async function openSpaces(desk: Desk): Promise<void> {
  const { send, memberOf, write, isoIn } = desk;
  await send('ada', 'startSpace', { spaceId: SPACES.ada });
  await send('ada', 'renameSpace', {
    spaceId: SPACES.ada,
    title: `${markOf('ada')} and friends`,
  });
  await send('ben', 'startSpace', { spaceId: SPACES.ben });
  await send('ben', 'joinSpace', { spaceId: SPACES.ada });
  await send('cleo', 'createSpace', { spaceId: SPACES.cleo });
  await send('moderator', 'startSpace', { spaceId: SPACES.moderator });
  await send('guest', 'startSpace', { spaceId: SPACES.guest });
  await send('visitor', 'startSpace', { spaceId: SPACES.visitor });
  await send('ada', 'addSpaceUser', {
    spaceId: SPACES.ada,
    userId: memberOf('cleo'),
  });
  for (const person of ['ada', 'ben'])
    await write(sql`
      INSERT INTO chess_game_session_seats
        (id, created_at, updated_at, owner_id, space_id, game_session_id, under_way)
      VALUES (${`${memberOf(person)}:${SPACES.ada}`}, ${isoIn(0)}, ${isoIn(0)},
        ${memberOf(person)}, ${SPACES.ada}, ${'game-session-in-the-space-of-ada'}, ${true})`);
}

export const A_GAME_ENDED_AT = '2023-11-14T21:13:20.000Z';
const FINISHED_GAMES = [
  { game: 'chess', white: FORMER, black: 'ada', outcome: 'white' },
  { game: 'chess', white: 'ada', black: 'ben', outcome: 'draw' },
  { game: 'chess', white: 'ben', black: 'ada', outcome: 'black' },
  { game: 'connect-four', white: 'ben', black: 'cleo', outcome: 'unscored' },
] as const;

async function rememberGames({ write, memberOf, isoIn }: Desk): Promise<void> {
  const seat = (person: string) => ({
    kind: 'person',
    person: memberOf(person),
  });
  for (const { game, white, black, outcome } of FINISHED_GAMES) {
    const id = `${SPACES.ada}:${white}-against-${black}`;
    const record = { id, white: seat(white), black: seat(black) };
    await write(sql`
      INSERT INTO game_finished_sessions
        (id, created_at, updated_at, space_id, game_id, white_id, black_id,
          outcome, started_at, ended_at, record)
      VALUES (${id}, ${isoIn(0)}, ${isoIn(0)}, ${SPACES.ada}, ${game},
        ${memberOf(white)}, ${memberOf(black)}, ${outcome}, ${isoIn(0)},
        ${A_GAME_ENDED_AT}, ${JSON.stringify(record)})`);
  }
}

async function makeFriends({ send, id, memberOf }: Desk): Promise<void> {
  const accepted = id();
  await send('ada', 'sendFriendRequest', {
    requestId: accepted,
    toUserId: memberOf('ben'),
  });
  await send('ben', 'acceptFriendRequest', { requestId: accepted });
  await send('cleo', 'sendFriendRequest', {
    requestId: id(),
    toUserId: memberOf('ada'),
  });
  await send('ben', 'sendFriendRequest', {
    requestId: id(),
    toUserId: memberOf('moderator'),
  });
  await send('cleo', 'blockUser', {
    userId: memberOf('guest'),
    blockId: id(),
    report: 'spam',
    target: { kind: 'space', contentId: SPACES.guest },
  });
}

type Shipped = {
  readonly definition: string;
  readonly witness: readonly string[];
};

const puzzleNamed = (title: string, definition: string) => ({
  title,
  description: '',
  difficulty: '',
  definition,
});

type Author = 'ada' | typeof FORMER;

type Solution = {
  readonly author: Author;
  readonly firstPosition: string;
  readonly actions: readonly string[];
};

async function solve(
  { send, id }: Desk,
  attemptId: string,
  { author, firstPosition, actions }: Solution
): Promise<void> {
  let parentId = firstPosition;
  for (const action of actions) {
    const positionId = id();
    await send(author, 'changePuzzleAttempt', {
      attemptId,
      parentId,
      positionId,
      command: { kind: 'play', action },
    });
    parentId = positionId;
  }
}

async function publishOnePuzzle(
  desk: Desk,
  { author, title }: { readonly author: Author; readonly title: string },
  { definition, witness }: Shipped
): Promise<{ readonly puzzleId: string; readonly revisionId: string }> {
  const { send, id } = desk;
  const [documentId, draftId, attemptId, positionId] = [id(), id(), id(), id()];
  await send(author, 'createPuzzleContent', {
    documentId,
    draftId,
    gameId: 'sokoban',
    kind: 'puzzle',
    body: puzzleNamed(`${markOf(author)} ${title}`, definition),
  });
  await send(author, 'startPuzzlePlaytest', {
    documentId,
    draftId,
    attemptId,
    positionId,
  });
  await solve(desk, attemptId, {
    author,
    firstPosition: positionId,
    actions: witness,
  });
  await send(author, 'publishPuzzleContent', {
    documentId,
    draftId,
    playtestAttemptId: attemptId,
  });
  return { puzzleId: documentId, revisionId: draftId };
}

async function shippedPuzzles(): Promise<readonly [Shipped, Shipped]> {
  const { puzzlePacksCatalog } = await loadBootGamePlugins();
  const [starter] = present(
    puzzlePacksCatalog.byId('sokoban')?.starterPacks,
    'the puzzle packs that ship with Sokoban'
  );
  return [
    present(starter?.puzzles[0], 'a first puzzle'),
    present(starter?.puzzles[1], 'a second puzzle'),
  ];
}

async function startSolving(
  { send, id }: Desk,
  person: 'ben' | 'cleo',
  revisionId: string,
  { witness }: Shipped
): Promise<void> {
  const [attemptId, positionId] = [id(), id()];
  await send(person, 'startPuzzleAttempt', {
    attemptId,
    positionId,
    revisionId,
    packRevisionId: null,
  });
  await send(person, 'changePuzzleAttempt', {
    attemptId,
    parentId: positionId,
    positionId: id(),
    command: { kind: 'play', action: present(witness[0], 'a first action') },
  });
}

async function publishPuzzles(desk: Desk): Promise<void> {
  const { send, id } = desk;
  const [shipped, another] = await shippedPuzzles();
  const author = 'ada';
  const published = await publishOnePuzzle(
    desk,
    { author, title: 'made this' },
    shipped
  );
  await publishOnePuzzle(desk, { author, title: 'made another' }, another);
  const [packId, packDraftId] = [id(), id()];
  await send('ada', 'createPuzzleContent', {
    documentId: packId,
    draftId: packDraftId,
    gameId: 'sokoban',
    kind: 'pack',
    body: puzzleNamed(
      `${markOf('ada')} made these`,
      JSON.stringify({ items: [published] })
    ),
  });
  await send('ada', 'publishPuzzleContent', {
    documentId: packId,
    draftId: packDraftId,
  });
  await send('cleo', 'createPuzzleContent', {
    documentId: id(),
    draftId: id(),
    gameId: 'sokoban',
    kind: 'puzzle',
    body: puzzleNamed(`${markOf('cleo')} made this`, shipped.definition),
  });
  await startSolving(desk, 'ben', published.revisionId, shipped);
}

type Match = {
  readonly gameId: string;
  readonly white: Host;
  readonly black: Host;
};

type Pairing = {
  readonly one: Host;
  readonly other: Host;
  readonly timeControl: string;
};

async function meet(
  { send, id, background, memberOf, find }: Desk,
  { one, other, timeControl }: Pairing
): Promise<Match> {
  for (const host of [one, other])
    await send(host, 'findChessOpponent', {
      spaceId: SPACES[host],
      requestId: id(),
      timeControl,
    });
  await background();
  const people = [memberOf(one), memberOf(other)].sort().join();
  const game = find(
    'chess_multiplayer_games',
    (row) =>
      row['outcome'] === 'ongoing' &&
      [row['white_id'], row['black_id']].sort().join() === people
  );
  const [white, black] =
    game['white_id'] === memberOf(one) ? [one, other] : [other, one];
  return { gameId: String(game['id']), white, black };
}

async function openChess(
  desk: Desk,
  between: Pick<Pairing, 'one' | 'other'>
): Promise<Match> {
  const { send, id } = desk;
  const match = await meet(desk, { ...between, timeControl: SLOW_CHESS });
  const { gameId, white, black } = match;
  for (const [revision, host, uci] of [
    [0, white, 'e2e4'],
    [1, black, 'e7e5'],
  ] as const)
    await send(host, 'playMultiplayerMove', {
      spaceId: SPACES[host],
      gameId,
      requestId: id(),
      revision,
      uci,
    });
  return match;
}

async function playEarlierMatches(desk: Desk): Promise<void> {
  for (const pairs of EARLIER_MATCHES) {
    for (const [one, other] of pairs) {
      const { gameId, white, black } = await openChess(desk, { one, other });
      for (const [host, command] of [
        [white, 'offerMultiplayerDraw'],
        [black, 'acceptMultiplayerDraw'],
      ] as const)
        await desk.send(host, command, {
          spaceId: SPACES[host],
          gameId,
          requestId: desk.id(),
        });
    }
    await desk.wait(HOUR_MS);
  }
}

async function playMatches(desk: Desk): Promise<void> {
  const { send, id } = desk;
  const finished = await openChess(desk, { one: 'cleo', other: 'moderator' });
  for (const command of ['resignMultiplayer', 'offerMultiplayerRematch'])
    await send('cleo', command, {
      spaceId: SPACES.cleo,
      gameId: finished.gameId,
      requestId: id(),
    });
  await meet(desk, {
    one: 'guest',
    other: 'visitor',
    timeControl: SLOW_BATTLESHIP,
  });
  const { gameId, black } = await openChess(desk, { one: 'ada', other: 'ben' });
  await send(black, 'offerMultiplayerDraw', {
    spaceId: SPACES[black],
    gameId,
    requestId: id(),
  });
}

async function solvePuzzles(desk: Desk): Promise<void> {
  const { send, id, write, memberOf, isoIn } = desk;
  for (const [puzzle, strength, deviation] of [
    ['chess-puzzle-1', 1500, 80],
    ['chess-puzzle-2', 1900, 120],
  ] as const)
    await write(sql`
      INSERT INTO chess_puzzles
        (id, created_at, updated_at, fen, moves, rating, rating_deviation,
          popularity, nb_plays, themes, game_url, opening_tags, position_key)
      VALUES (${puzzle}, ${isoIn(0)}, ${isoIn(0)}, ${CHESS_POSITION}, ${'f1b5 a7a6'},
        ${strength}, ${deviation}, ${90}, ${100}, ${'[]'}, ${''}, ${'[]'}, ${puzzle})`);
  await send('ben', 'appendPuzzleInteraction', {
    interactionId: id(),
    ownerId: memberOf('ben'),
    puzzleId: 'chess-puzzle-1',
    puzzleRating: 1500,
    kind: 'started',
    solveIdx: 0,
  });
  await send('ben', 'consumeQuota', {
    id: id(),
    quota: 'puzzle.hint.use',
    idempotencyKey: id(),
  });
  await send('ada', 'completeGameLesson', { game: 'chess', lesson: 'opening' });
}

async function subscribe(desk: Desk): Promise<void> {
  const { write, id, memberOf, isoIn, send, background } = desk;
  await write(sql`
    INSERT INTO auth_external_accounts
      (id, created_at, updated_at, user_id, provider, external_id)
    VALUES (${id()}, ${isoIn(0)}, ${isoIn(0)}, ${memberOf('ben')},
      ${`billing:${LEAVING_MEMBER.provider}`}, ${LEAVING_MEMBER.customerId})`);
  await send('ben', 'refreshSubscription', {});
  await background();
}

async function operate(desk: Desk): Promise<void> {
  const { send, id, write, upload, memberOf, deviceOf, isoIn } = desk;
  await write(sql`
    INSERT INTO population_live_sessions
      (id, created_at, updated_at, account_id, device_id, place, activity, heartbeat_at)
    VALUES (${id()}, ${isoIn(0)}, ${isoIn(0)}, ${memberOf('ben')}, ${deviceOf('ben')},
      ${'space'}, ${'playing'}, ${isoIn(HOUR_MS)})`);
  await send('moderator', 'startPuzzleImport', {
    namespace: '',
    source: 'lichess',
    uploadId: id(),
    sourceId: id(),
    filename: 'puzzles.csv',
    chunks: 3,
  });
  await upload('moderator', 'PuzzleId,FEN,Moves\n');
}

async function knowSomebodyWhoLeft(desk: Desk): Promise<void> {
  const { send, id, memberOf, write, isoIn, background, wait } = desk;
  await send(FORMER, 'startSpace', { spaceId: SPACES[FORMER] });
  await send(FORMER, 'joinSpace', { spaceId: SPACES.ada });
  await send('ben', 'joinSpace', { spaceId: SPACES[FORMER] });
  const [accepted, ignored] = [id(), id()];
  for (const [requestId, person] of [
    [accepted, 'ada'],
    [ignored, 'cleo'],
  ] as const)
    await send(FORMER, 'sendFriendRequest', {
      requestId,
      toUserId: memberOf(person),
    });
  await send('ada', 'acceptFriendRequest', { requestId: accepted });
  await send('ben', 'blockUser', {
    userId: memberOf(FORMER),
    blockId: id(),
    report: 'spam',
    target: { kind: 'space', contentId: SPACES[FORMER] },
  });
  const [shipped] = await shippedPuzzles();
  const { revisionId } = await publishOnePuzzle(
    desk,
    { author: FORMER, title: 'made this' },
    shipped
  );
  await startSolving(desk, 'cleo', revisionId, shipped);
  await openChess(desk, { one: FORMER, other: 'cleo' });
  await write(
    sql`UPDATE idp_sessions SET created_at = ${isoIn(0)} WHERE user_id = ${`identity-of-${FORMER}`}`
  );
  await send(FORMER, LEAVING, { confirmed: true });
  await background();
  await wait(ERASED_AFTER_MS);
  await background();
}

export async function addStartingContent(desk: Desk): Promise<void> {
  await introduce(desk);
  await desk.wait(NAMES_CAN_CHANGE_AFTER_MS);
  await openSpaces(desk);
  await rememberGames(desk);
  await playEarlierMatches(desk);
  await knowSomebodyWhoLeft(desk);
  await makeFriends(desk);
  await publishPuzzles(desk);
  await playMatches(desk);
  await solvePuzzles(desk);
  await subscribe(desk);
  await operate(desk);
  await desk.background();
  await desk.send('moderator', 'sendFriendRequest', {
    requestId: desk.id(),
    toUserId: desk.memberOf('ada'),
  });
}
