import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import { compareCodeUnit } from '@product/chess-puzzle-shared/code-unit-order';
import {
  LICHESS_PUZZLE_CSV_COLUMNS,
  validateLichessPuzzleRow,
} from '@product/chess-puzzle-shared/puzzle-records';

const PER_BAND = 2200;
const PER_THEME = 48;

type Candidate = {
  readonly line: string;
  readonly band: number;
  readonly popularity: number;
  readonly plays: number;
  readonly deviation: number;
};

function qualityFloor(rating: number) {
  if (rating >= 2800) return { popularity: 85, plays: 100, deviation: 100 };
  if (rating < 600 || rating >= 2400)
    return { popularity: 90, plays: 200, deviation: 85 };
  return { popularity: 95, plays: 1000, deviation: 85 };
}

export function candidate(line: string): Candidate | null {
  if (line.includes('"')) return null;
  const cells = line.split(',');
  const rating = Number(cells[3]);
  const deviation = Number(cells[4]);
  const popularity = Number(cells[5]);
  const plays = Number(cells[6]);
  const floor = qualityFloor(rating);
  if (
    !(
      rating >= 400 &&
      rating < 3000 &&
      deviation <= floor.deviation &&
      popularity >= floor.popularity &&
      plays >= floor.plays
    )
  )
    return null;
  return { line, band: Math.floor(rating / 200), popularity, plays, deviation };
}

function position(fen: string, moves: readonly string[]): string {
  const setup = chessTurnGame.rules.play(fen, moves[0] ?? '', '', []);
  if (setup === null) throw new Error('Invalid setup');
  return setup.position.split(' ').slice(0, 4).join(' ');
}

function splitRow(line: string) {
  const cells = line.split(',');
  return { cells, id: cells[0] ?? '', tags: cells[7] ?? '' };
}

function scarce(tags: string, themes: ReadonlyMap<string, number>): boolean {
  return tags.split(' ').some((tag) => (themes.get(tag) ?? 0) < PER_THEME);
}

type Starter = {
  readonly id: string;
  readonly fen: string;
  readonly moves: string;
};

export function selectLibrary(
  candidates: Candidate[],
  starter: readonly Starter[]
): string[] {
  const ids = new Set(starter.map((row) => row.id));
  const boards = new Set(
    starter.map((row) => position(row.fen, row.moves.split(' ')))
  );
  const bands = new Map<number, number>();
  const themes = new Map<string, number>();
  const rows: string[] = [];
  candidates.sort(
    (a, b) =>
      b.popularity - a.popularity ||
      b.plays - a.plays ||
      a.deviation - b.deviation ||
      compareCodeUnit(a.line, b.line)
  );

  function consider({ line, band }: Candidate, reserve: boolean): void {
    const count = bands.get(band) ?? 0;
    if (count >= PER_BAND) return;
    const { cells, id, tags } = splitRow(line);
    if (ids.has(id)) return;
    if (reserve && !scarce(tags, themes)) return;
    const result = validateLichessPuzzleRow(
      Object.fromEntries(
        LICHESS_PUZZLE_CSV_COLUMNS.map((name, i) => [name, cells[i]])
      )
    );
    if (!result.ok) return;
    const puzzle = result.puzzle;
    const board = position(puzzle.fen, puzzle.moves);
    if (boards.has(board)) return;
    ids.add(puzzle.id);
    boards.add(board);
    bands.set(band, count + 1);
    for (const tag of puzzle.themes) {
      themes.set(tag, (themes.get(tag) ?? 0) + 1);
    }
    rows.push(line);
  }

  for (const row of candidates) consider(row, true);
  for (const row of candidates) consider(row, false);
  return rows.sort(compareCodeUnit);
}
