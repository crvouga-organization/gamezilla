// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { journey } from '@product/experience-harness/catalog';
import { expect } from '@playwright/test';
import { motifs } from './catalogue';
import { root } from './environment';

async function move(a: Player, from: string, to: string) {
  for (const cell of [from, to])
    await a.loc(H.chessPuzzleBoard + '-square-' + cell).press('Enter');
}
async function position(
  d: Director,
  id: string,
  title: string,
  side = 'White'
) {
  const a = d.actor('A');
  await d.step(
    ['position-' + id, 'Positions', 'A'],
    'Open ' + title,
    'The puzzle link loads the requested position and announces who is to play',
    async () => {
      await a.goto('/chess/puzzle/' + id);
      await a.attribute('puzzle-assistant', 'data-puzzle', id);
      await a.see(H.chessPuzzleAnnouncement, side + ' to move');
      await expect(
        a.page
          .getByText(side + ' pieces at the bottom.', { exact: false })
          .first()
      ).toBeAttached();
      await a.see(H.chessPuzzleActionHint);
    }
  );
}
async function mate(d: Director, a: Player) {
  await position(d, 'solveMM1', 'the two-rook mate');
  await d.step(
    ['alternate', 'Checkmate', 'A'],
    'Play Ra8# instead of the listed Rb8#',
    'Checkmate with the other rook is accepted as a solution',
    async () => {
      await move(a, 'a7', 'a8');
      await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
      await a.see(H.chessPuzzleMovePly(1), 'Ra8#');
      await a.see(H.chessPuzzleSummaryNext);
    }
  );
}
async function promote(d: Director, a: Player) {
  await position(d, 'solveBP1', 'the reversed promotion position', 'Black');
  const option = 'chess-puzzle-board-promotion-';
  await d.step(
    ['choice', 'Promotion', 'A'],
    'Advance the black pawn to e1',
    'The solver chooses among four pieces before the move is scored',
    async () => {
      await move(a, 'e2', 'e1');
      for (const piece of ['q', 'r', 'b', 'n']) await a.see(option + piece);
      await a.absent(H.chessPuzzleSummary);
    }
  );
  await d.step(
    ['knight', 'Promotion', 'A'],
    'Choose a knight',
    'The move gives check and solves the puzzle',
    async () => {
      await a.hit(option + 'n');
      await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
      await a.see(H.chessPuzzleMovePly(1), 'e1=N+');
      await a.absent(option + 'q');
    }
  );
}
async function rules(d: Director) {
  const csv = readFileSync(
    join(
      root,
      'product/games/chess/chess-puzzle-harness/fixtures/chess-puzzles-motifs.harness.csv'
    ),
    'utf8'
  );
  const a = await motifs(d, csv);
  await mate(d, a);
  await promote(d, a);
  for (const [id, title, from, to] of [
    ['solveEP1', 'en passant', 'e5', 'd6'],
    ['solveCAS1', 'castling', 'e1', 'g1'],
    ['solveCK1', 'an escape from check', 'h1', 'h4'],
    ['solveFM1', 'a faster mate', 'b7', 'b8'],
  ] as const) {
    await position(d, id, title);
    await d.step(
      ['win-' + id, 'Special moves', 'A'],
      'Play ' + from + ' to ' + to,
      'The move solves the puzzle',
      async () => {
        await move(a, from, to);
        await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
        await a.see(H.chessPuzzleSummaryNext);
      }
    );
  }
}
export const chessRules: Plan = {
  spec: journey({
    id: 'puzzle-rules',
    title: 'Another mate and a knight promotion',
    description:
      'Load the chess rules fixture on the local stack and solve named positions from their links. Includes en passant, castling and escaping check.',
    features: ['catalogue', 'chess', 'games', 'puzzles'],
    roles: ['Editor and solver'],
    routes: [
      '/admin/puzzles',
      '/admin/puzzles/chess',
      '/chess/puzzle/:puzzleId',
      '/space/:spaceId',
    ],
    states: [
      'loaded',
      'alternative mate',
      'promotion choice',
      'check',
      'solved',
    ],
    sources: [
      'chess/solve-chess-rules',
      'chess/puzzle-objective',
      'games/puzzle-objective',
    ],
  }),
  perform: rules,
};
