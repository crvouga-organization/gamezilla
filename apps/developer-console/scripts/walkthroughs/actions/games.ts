import { expect } from '@playwright/test';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import { passThreeHeartsCards } from '@product/app-shell-harness/hearts-trick-journey';
import { openGameSetupInSpace } from '@product/app-shell-harness/journey-gestures';
import {
  PLAY_E4,
  tapFindOpponent,
} from '@product/app-shell-harness/multiplayer-journey';
import {
  chooseMultiplayerTimeControl,
  openMultiplayerFind,
} from '@product/app-shell-harness/multiplayer-time-control-gesture';
import { pongJourneyStart } from '@product/app-shell-harness/pong-journey-court';
import {
  expectNextPuzzleReady,
  solveChessPuzzleByHint,
} from '@product/app-shell-harness/puzzle-gestures';
import {
  expectPuzzlePlayable,
  startChessPuzzle,
} from '@product/app-shell-harness/space-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { noMatchMove, seeMatchMove } from './board-moves';
import { expectStarterPacks, openPackSection } from './content';
import { findWin } from './history';
import { queue } from './play';
import { hosting } from './variants';

function bot(id: string, name: string, control: string, source: string): Plan {
  const board = 'game-session-board-';
  return {
    spec: journey({
      id,
      title: `${name} against bots`,
      description: `Explore the ${name} choices and start a local table with computer opponents.`,
      features: ['games', id],
      roles: ['Player'],
      states: ['discovery', 'playing', control],
      routes: spaceRoutes,
      sources: [`journeys/${source}`],
    }),
    async perform(d) {
      await hosting(d);
      const a = d.actor('A');
      await d.step(
        ['choices', 'Game menu', 'A'],
        'Inspect ' + name,
        'A computer opponent is available',
        async () => {
          await a.hit(H.gameMenu(id));
          await a.see(H.gameChoice('vs-bot'));
        }
      );
      await d.step(
        ['board', name, 'A'],
        'Start against bots',
        'The ' + name + ' board shows its ' + control + ' control',
        async () => {
          await a.hit(H.gameChoice('vs-bot'));
          await a.hit('game-session-start');
          if (id === 'battleship') {
            await a.see('game-session-setup');
            await a.hit('game-session-setup-random');
            await a.hit('game-session-setup-choose');
          }
          await a.see(board + control);
          await a.see('game-session-content');
        }
      );
      await firstAction(d, { id, control, name });
    },
  };
}
async function firstAction(
  d: Director,
  { id, control, name }: { id: string; control: string; name: string }
) {
  const a = d.actor('A'),
    board = 'game-session-board-';
  if (id === 'hearts')
    await d.step(
      ['pass', name, 'A'],
      'Select three cards to pass',
      'The hand moves from passing to trick play',
      async () => {
        await passThreeHeartsCards(a.ui);
        await expectHeartsTrick(a);
      }
    );
  if (id === 'quoridor')
    await d.step(
      ['advance', name, 'A'],
      'Advance the pawn to e2',
      'Move history records e2 as the first move',
      async () => {
        await a.hit(board + control);
        await expectQuoridorMove(a);
      }
    );
}

export async function expectHeartsTrick(a: Pick<Player, 'absent' | 'see'>) {
  await a.absent('game-session-board-pass');
  await a.see('game-session-content');
  await a.see('game-session-status', 'Your turn.');
}

export async function expectQuoridorMove(a: Pick<Player, 'ui' | 'see'>) {
  await withBoardMoves(a.ui, () => a.see('game-session-review-move-1', 'e2'));
}

function packs(id: 'numberlink' | 'sokoban', name: string): Plan {
  return {
    spec: journey({
      id,
      title: name + ' packs',
      description: 'Browse puzzles, personal creations and previous attempts.',
      features: ['games', 'puzzles', id],
      roles: ['Creator'],
      states: ['packs', 'build', 'history'],
      routes: spaceRoutes,
      sources: ['journeys/' + id + '-packs'],
      device: 'tablet',
      theme: 'dark',
    }),
    async perform(d) {
      await hosting(d);
      const a = d.actor('A');
      for (const [section, control, title] of [
        ['play', 'content-play-packs', 'Explore puzzle packs'],
        ['build', 'content-library-mine', 'Inspect personal creations'],
        ['history', 'content-library-history', 'Check previous attempts'],
      ] as const)
        await d.step(
          [section, name, 'A'],
          title,
          section === 'play'
            ? `The starter list shows a ${name} pack`
            : 'The ' + section + ' section is visible',
          async () => {
            await openPackSection(a, id, section);
            await a.see(control);
            if (section === 'play') await expectStarterPacks(a, id);
          }
        );
    },
  };
}
export async function find(d: Director, id: string, family = id) {
  await hosting(d);
  await d.step(
    ['pool', 'Matchmaking', d.all],
    'Select ' + id + ' in separate spaces',
    'Each player can search in the same pool',
    () =>
      d.together(d.all, async (p) => {
        await openGameSetupInSpace(p.ui, id, 'multiplayer', family);
        if (id === 'pong' || id === 'hearts') await openMultiplayerFind(p.ui);
        else await chooseMultiplayerTimeControl(p.ui, '5+0');
        await p.see('multiplayer-find');
      })
  );
  const early = d.all.slice(0, -1),
    last = d.all.slice(-1);
  await d.step(
    ['waiting', 'Matchmaking', early],
    'Enter the pool',
    'The queue stays open until the last player arrives',
    () =>
      d.together(early, async (p) => {
        await tapFindOpponent(p.ui);
        await p.see('multiplayer-waiting');
      })
  );
  await d.step(
    ['match', 'Matchmaking', last],
    'Fill the last seat',
    'All players share a game and have distinct seats',
    async () => {
      await tapFindOpponent(d.actor(last).ui);
      await d.together(d.all, (p) => p.see('multiplayer-game'));
      await checkSeats(d);
    }
  );
}
async function checkSeats(d: Director) {
  const key = await d
    .actor('A')
    .loc('multiplayer-game')
    .getAttribute('data-game-id');
  const seats = new Set<string>();
  await d.together(d.all, (p) =>
    p.verify('Same match and a unique seat', async () => {
      if (!key) throw Error('No game id');
      await expect(p.loc('multiplayer-game')).toHaveAttribute(
        'data-game-id',
        key
      );
      const seat =
        d.all.length > 2
          ? await p.loc('multiplayer-colour').innerText()
          : await p.loc('multiplayer-seat-near').getAttribute('data-side');
      if (!seat || seats.has(seat))
        throw Error(`Missing or duplicate seat ${seat}`);
      seats.add(seat);
      return seat;
    })
  );
}
export const games: Plan[] = [
  {
    spec: journey({
      id: 'connect',
      title: 'Four in a column',
      description:
        'Two independent hosts match and play Connect Four to a win.',
      features: ['matchmaking', 'games'],
      roles: ['Host', 'Opponent'],
      states: ['queue', 'turns', 'victory', 'loss', 'history'],
      routes: [...spaceRoutes, '/profile', '/profile/games'],
      sources: ['journeys/connect-four-game', 'play/matched-game-turns'],
    }),
    async perform(d) {
      await find(d, 'connect-four');
      const a = d.actor('A'),
        b = d.actor('B');
      const first =
          (await a.loc('multiplayer-game').getAttribute('data-can-move')) ===
          'true'
            ? a
            : b,
        second = first === a ? b : a;
      for (let i = 0; i < 7; i++) {
        const p = i % 2 ? second : first;
        await d.step(
          [`drop-${i + 1}`, 'Connect Four', p.id],
          `Drop a disc into column ${(i % 2) + 1}`,
          `Both boards register move ${i + 1}`,
          async () => {
            const col = p.loc(`multiplayer-board-column-${(i % 2) + 1}`);
            await expect(col).toBeEnabled();
            await col.press('Enter');
            await d.together(d.all, async (q) => {
              if (i === 6) await q.see('game-result-close');
              await withBoardMoves(q.ui, () =>
                q.see(`multiplayer-move-${i + 1}`)
              );
            });
          }
        );
      }
      await d.step(
        ['result', 'Connect Four', d.all],
        'Review the result',
        'The first player wins',
        async () => {
          await first.see('multiplayer-announcement', 'You won');
          await second.see('multiplayer-announcement', 'You lost');
        }
      );
      await findWin(d, first);
    },
  },
  {
    spec: journey({
      id: 'four',
      title: 'Four seats at one table',
      description:
        'Three hosts queue together. The fourth completes a Hearts match.',
      features: ['matchmaking', 'games'],
      roles: ['Host', 'Second host', 'Third host', 'Fourth host'],
      states: ['eligible', 'waiting', 'matched', 'dealt'],
      routes: spaceRoutes,
      sources: ['play/four-seat-matchmaking'],
    }),
    async perform(d) {
      await find(d, 'hearts');
      await d.step(
        ['hand', 'Hearts', d.all],
        'Inspect four private hands',
        'Each player sees the assigned direction and the same no-passing rule',
        () =>
          d.together(d.all, (p) => p.see('multiplayer-announcement', 'You are'))
      );
    },
  },
  {
    spec: journey({
      id: 'pong',
      title: 'The first serve',
      description:
        'Two hosts enter an unclocked pool and receive opposing paddles.',
      features: ['matchmaking', 'games'],
      roles: ['Host', 'Opponent'],
      states: ['waiting', 'matched', 'serve'],
      routes: spaceRoutes,
      sources: ['journeys/pong-game', 'play/matched-game-without-turns'],
    }),
    async perform(d) {
      await find(d, 'pong');
      await d.step(
        ['serve', 'Pong', d.all],
        'Follow the first serve',
        'Each client renders a live court and an assigned paddle',
        () =>
          d.together(d.all, (p) =>
            p.verify('Court and paddle', async () => {
              const v = await pongJourneyStart(p.ui);
              return v.side + ' to ' + v.targetScore;
            })
          )
      );
    },
  },
  {
    spec: journey({
      id: 'puzzle',
      title: 'A guided chess puzzle',
      description: 'Use hints to finish a puzzle and open the next challenge.',
      features: ['games', 'puzzles'],
      roles: ['Solver'],
      states: ['playable', 'hint', 'solved', 'next'],
      routes: spaceRoutes,
      sources: ['journeys/chess-puzzle-history'],
    }),
    async perform(d) {
      await hosting(d);
      const a = d.actor('A');
      await d.step(
        ['board', 'Puzzles', 'A'],
        'Open a chess puzzle',
        'A playable board is rendered',
        async () => {
          await startChessPuzzle(a.ui);
          await expectPuzzlePlayable(a.ui);
          await a.see(H.puzzleFeedBoard);
        }
      );
      await d.step(
        ['solve', 'Puzzles', 'A'],
        'Follow the hints',
        'A summary replaces the puzzle',
        async () => {
          await solveChessPuzzleByHint(a.ui).catch(async (e) => {
            if (!(await a.loc(H.puzzleFeedSummary).isVisible())) throw e;
          });
          await a.see(H.puzzleFeedSummary);
          await a.verify('Puzzle solved', () =>
            a.page.getByText('Solved', { exact: true }).first().innerText()
          );
        }
      );
      await d.step(
        ['next', 'Puzzles', 'A'],
        'Continue to the next puzzle',
        'A new challenge is ready',
        async () => {
          await expectNextPuzzleReady(a.ui);
          await a.see(H.puzzleFeedBoard);
        }
      );
    },
  },
  bot('quoridor', 'Quoridor', 'action-e2', 'quoridor-game'),
  bot('hearts', 'Hearts', 'pass', 'hearts-start'),
  bot('battleship', 'Battleship', 'view-panels', 'battleship-game'),
  bot('word-tiles', 'Word Tiles', 'rack', 'word-tiles-start'),
  bot('light-cycles', 'Light Cycles', 'arena', 'light-cycles-start'),
  packs('numberlink', 'Numberlink'),
  packs('sokoban', 'Sokoban'),
];

games.push({
  spec: journey({
    id: 'pairs',
    title: 'One pool, two matches',
    description:
      'Three more hosts enter a waiting player’s pool at once. Each player gets one opponent and sees only the moves on their board.',
    features: ['matchmaking', 'games', 'spaces'],
    roles: [
      'First searcher',
      'Concurrent player',
      'Concurrent player',
      'Concurrent player',
    ],
    routes: spaceRoutes,
    states: ['waiting', 'concurrent search', 'matched', 'independent boards'],
    sources: [
      'matchmaking/competing-waits',
      'matchmaking/waiting-for-a-match',
      'matchmaking/being-matched',
      'chess/board-independence',
    ],
  }),
  async perform(d) {
    await hosting(d);
    await queue(d, d.all);
    const boards = new Map<string, Player[]>();
    await d.step(
      ['pairs', 'Matchmaking', 'BCD'],
      'Join Alice’s pool together',
      'Four players receive exactly two games, with two distinct colours per game',
      async () => {
        await d.together('BCD', (p) => tapFindOpponent(p.ui));
        await d.together(d.all, async (p) => {
          await p.see('multiplayer-game');
          await p.absent('multiplayer-waiting');
          const id = await p
            .loc('multiplayer-game')
            .getAttribute('data-game-id');
          if (!id) throw Error('Game without a shared identity');
          boards.set(id, [...(boards.get(id) ?? []), p]);
        });
        await d.actor('A').verify('Two separate pairs', async () => {
          expect(boards.size).toBe(2);
          for (const pair of boards.values()) await orderSeats(pair);
          return [...boards.values()].map(pairNames).join(' and ');
        });
      }
    );
    const groups = [...boards.values()];
    const players = groups.find((pair) => pair.includes(d.actor('A'))),
      others = groups.find((pair) => pair !== players);
    const white = players?.[0];
    if (!white || !players || !others) throw Error('No separate games');
    await d.step(
      ['independent', 'Blitz', white.id],
      'Play e4 on Alice’s board',
      'Both players in Alice’s game see e4. The other game has no moves.',
      async () => {
        await PLAY_E4(white.ui);
        await d.together(players.map((p) => p.id).join(''), (p) =>
          seeMatchMove(p, 1, 'e4')
        );
        await d.together(others.map((p) => p.id).join(''), async (p) => {
          await p.see('multiplayer-game');
          await noMatchMove(p, 1);
        });
      }
    );
  },
});
const pairNames = (pair: Player[]) => pair.map((p) => p.meta.name).join(' vs ');
async function orderSeats(pair: Player[]) {
  expect(pair).toHaveLength(2);
  const colours = await Promise.all(
    pair.map((p) => p.loc('multiplayer-colour').innerText())
  );
  expect(colours.filter((c) => c.includes('White'))).toHaveLength(1);
  expect(colours.filter((c) => c.includes('Black'))).toHaveLength(1);
  if (colours[0]?.includes('Black')) pair.reverse();
}
games.push({
  spec: journey({
    id: 'puzzle-skip',
    title: 'Skip a puzzle and start again',
    description:
      'Abandon a puzzle, inspect the summary and open the next challenge.',
    features: ['games', 'puzzles', 'chess'],
    roles: ['Solver'],
    states: ['playable', 'abandoned', 'next'],
    routes: spaceRoutes,
    sources: ['play/puzzle-skip-clock', 'play/puzzle-guest-play'],
  }),
  async perform(d) {
    await hosting(d);
    const a = d.actor('A');
    await d.step(
      ['start', 'Puzzles', 'A'],
      'Open a puzzle',
      'A guest may skip the challenge',
      async () => {
        await startChessPuzzle(a.ui);
        await expectPuzzlePlayable(a.ui);
        await a.see(H.puzzleFeedActionSkip);
      }
    );
    await d.step(
      ['skip', 'Puzzles', 'A'],
      'Skip the puzzle',
      'The attempt is marked skipped and the next puzzle is offered',
      async () => {
        await a.hit(H.puzzleFeedActionSkip);
        await a.see(H.puzzleFeedSummary, 'skipped');
        await a.see(H.puzzleFeedSummaryNext);
      }
    );
    await d.step(
      ['next', 'Puzzles', 'A'],
      'Choose the next puzzle',
      'Another puzzle is playable',
      async () => {
        await expectNextPuzzleReady(a.ui);
        await a.see(H.puzzleFeedBoard);
        await a.absent(H.puzzleFeedSummary);
      }
    );
  },
});
