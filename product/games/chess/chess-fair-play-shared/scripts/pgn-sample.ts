import { present } from '@platform/assert-shared/present';
import * as z from 'zod';

const gameSchema = z.object({
  white: z.number(),
  black: z.number(),
  control: z.string(),
  san: z.array(z.string()).readonly(),
  clocks: z.array(z.number()).readonly(),
});
const personSchema = z.object({
  games: z.array(gameSchema.extend({ side: z.enum(['white', 'black']) })),
});
export const sampleSchema = z.object({
  singles: z.array(gameSchema).readonly(),
  people: z.array(personSchema).readonly(),
});

export type SampledGame = Readonly<z.infer<typeof gameSchema>>;
type SampledPerson = Readonly<z.infer<typeof personSchema>>;

type Chunks = AsyncIterable<Uint8Array>;

export type PgnGame = {
  readonly tags: ReadonlyMap<string, string>;
  readonly moves: string;
};

export type Sample = Readonly<z.infer<typeof sampleSchema>>;

const BANDS = [1_000, 1_300, 1_600, 1_900, 2_200, 2_500, 3_300] as const;
const SINGLES_PER_BAND = 200;
const PEOPLE_PER_BAND = 25;
export const GAMES_PER_PERSON = 5;

const FASTEST_SECONDS = 180;
const SHORTEST_PLIES = 50;
const LONGEST_PLIES = 160;
const WIDEST_RATING_GAP = 200;
const FOLLOWED = 3;

function bandOf(rating: number): number | null {
  const above = BANDS.findIndex((from) => rating < from);
  return above <= 0 ? null : above - 1;
}

function playable(control: string): boolean {
  const [base, increment] = control.split('+').map(Number);
  if (base === undefined || increment === undefined) return false;
  return base + 40 * increment >= FASTEST_SECONDS;
}

function ratingsOf(tags: ReadonlyMap<string, string>) {
  const white = Number(tags.get('WhiteElo'));
  const black = Number(tags.get('BlackElo'));
  if (!(Math.abs(white - black) <= WIDEST_RATING_GAP)) return null;
  if (bandOf(white) === null || bandOf(black) === null) return null;
  return { white, black };
}

function betweenPeople(tags: ReadonlyMap<string, string>): boolean {
  return (
    tags.get('WhiteTitle') !== 'BOT' &&
    tags.get('BlackTitle') !== 'BOT' &&
    ['Normal', 'Time forfeit'].includes(tags.get('Termination') ?? '')
  );
}

export function sanOf(moves: string): string[] {
  return moves
    .replace(/\{[^}]*\}/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^\d+\.+/, ''))
    .filter((word) => /^[a-hKQRBNO]/.test(word))
    .map((word) => word.replace(/[?!]+$/, ''));
}

function sampledGame({ moves, tags }: PgnGame): SampledGame | null {
  const control = tags.get('TimeControl') ?? '';
  const ratings = ratingsOf(tags);
  if (ratings === null || !playable(control) || !betweenPeople(tags))
    return null;
  const clocks = [...moves.matchAll(/\[%clk (\d+):(\d\d):(\d\d)\]/g)].map(
    ([, hours, minutes, seconds]) =>
      Number(hours) * 3_600 + Number(minutes) * 60 + Number(seconds)
  );
  const san = sanOf(moves);
  if (san.length < SHORTEST_PLIES || san.length !== clocks.length) return null;
  return {
    ...ratings,
    control,
    san: san.slice(0, LONGEST_PLIES),
    clocks: clocks.slice(0, LONGEST_PLIES),
  };
}

function followed(name: string): boolean {
  return Number(Bun.hash(name) % BigInt(FOLLOWED)) === 0;
}

class PgnSampler {
  private readonly singles = new Map<number, SampledGame[]>();
  private readonly people = new Map<string, SampledPerson['games'][number][]>();

  add(game: PgnGame): void {
    const white = game.tags.get('White') ?? '';
    const black = game.tags.get('Black') ?? '';
    if (followed(white)) this.person(white, 'white', game);
    else if (followed(black)) this.person(black, 'black', game);
    else this.single(game);
  }

  private person(name: string, side: 'white' | 'black', pgn: PgnGame): void {
    const games = this.people.get(name) ?? [];
    if (games.length === GAMES_PER_PERSON) return;
    const game = sampledGame(pgn);
    if (game !== null) this.people.set(name, [...games, { ...game, side }]);
  }

  private single(pgn: PgnGame): void {
    const band = bandOf(Number(pgn.tags.get('WhiteElo')));
    if (band === null) return;
    const games = this.singles.get(band) ?? [];
    if (games.length === SINGLES_PER_BAND) return;
    const game = sampledGame(pgn);
    if (game !== null) this.singles.set(band, [...games, game]);
  }

  sample(): Sample {
    const people = new Map<number, SampledPerson[]>();
    for (const games of this.people.values()) {
      const [first] = games;
      if (first === undefined || games.length < GAMES_PER_PERSON) continue;
      const band = present(bandOf(first[first.side]), 'a rating in the bands');
      const others = people.get(band) ?? [];
      if (others.length < PEOPLE_PER_BAND)
        people.set(band, [...others, { games }]);
    }
    return { singles: inTurns(this.singles), people: inTurns(people) };
  }
}

function inTurns<Item>(bands: ReadonlyMap<number, readonly Item[]>): Item[] {
  const longest = Math.max(
    0,
    ...[...bands.values()].map((band) => band.length)
  );
  return Array.from({ length: longest }, (_, index) =>
    [...bands.keys()]
      .sort((a, b) => a - b)
      .flatMap((band) => bands.get(band)?.slice(index, index + 1) ?? [])
  ).flat();
}

export async function samplePgn(chunks: Chunks): Promise<Sample> {
  const sampler = new PgnSampler();
  for await (const game of pgnGames(chunks)) sampler.add(game);
  return sampler.sample();
}

export async function* pgnGames(chunks: Chunks): AsyncGenerator<PgnGame> {
  let tags = new Map<string, string>();
  for await (const line of linesOf(chunks)) {
    const tag = /^\[(\w+) "([^"]*)"\]$/.exec(line);
    if (tag?.[1] !== undefined && tag[2] !== undefined) {
      tags.set(tag[1], tag[2]);
    } else if (line.startsWith('1.')) {
      yield { tags, moves: line };
      tags = new Map();
    }
  }
}

async function* linesOf(chunks: Chunks): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of chunks) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    yield* lines;
  }
  if (rest !== '') yield rest;
}
