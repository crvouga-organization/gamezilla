// @io-wall-ok filesystem process

import { createReadStream } from 'node:fs';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { present } from '@platform/assert-shared/present';
import type { ChessReviewMove } from '@product/chess-companion-shared/game-review';
import { finished } from '@product/chess-companion-shared/slices';
import { evaluateChessMoves } from '@product/chess-fair-play-shared/chess-engine-agreement';
import * as z from 'zod';
import { fitAgreementModel } from './agreement-fit';
import {
  type AgreementSample,
  type WrittenPlay,
  writeMoves,
} from './agreement-sample';
import {
  type ComputerPlayer,
  playComputers,
  replay,
  seededRandom,
} from './computer-games';
import {
  GAMES_PER_PERSON,
  type Sample,
  type SampledGame,
  samplePgn,
  sampleSchema,
} from './pgn-sample';

const FITTED_SINGLES = 360;
const EVALUATED_PLIES = 100;
const FIXTURE = fileURLToPath(
  new URL('../tests/fixtures/engine-agreement.json', import.meta.url)
);

const PAIRS: readonly (readonly [ComputerPlayer, ComputerPlayer, number])[] = [
  ['hard', 'hard', 10],
  ['medium', 'medium', 10],
  ['easy', 'easy', 10],
  ['deep', 'hard', 20],
  ['helped', 'medium', 20],
];

const playSchema = z.object({ rating: z.number(), moves: z.string() });
const judgedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('single'), play: playSchema }),
  z.object({
    kind: z.literal('person'),
    person: z.number(),
    play: playSchema,
  }),
  z.object({
    kind: z.literal('computer'),
    player: z.enum(['easy', 'medium', 'hard', 'deep', 'helped']),
    moves: z.string(),
  }),
]);
type Judged = z.infer<typeof judgedSchema>;

async function sampleIn(file: string): Promise<Sample> {
  return sampleSchema.parse(JSON.parse(await readFile(file, 'utf8')));
}

function evaluated(moves: readonly ChessReviewMove[]) {
  return finished(evaluateChessMoves(moves.slice(0, EVALUATED_PLIES)));
}

function playsOf(game: SampledGame): Record<'white' | 'black', WrittenPlay> {
  const evaluations = evaluated(replay(game.san));
  return {
    white: { rating: game.white, moves: writeMoves(evaluations, 'white') },
    black: { rating: game.black, moves: writeMoves(evaluations, 'black') },
  };
}

function* work({ singles, people }: Sample): Generator<() => Judged[]> {
  for (const game of singles.slice(0, FITTED_SINGLES))
    yield () =>
      Object.values(playsOf(game)).map((play) => ({ kind: 'single', play }));
  let played = 0;
  for (const [white, black, games] of PAIRS)
    for (let index = 0; index < games; index++) {
      const seed = ++played;
      const opening = present(singles.at(-seed), 'an opening').san.slice(0, 10);
      const seats: [ComputerPlayer, ComputerPlayer] =
        index % 2 === 0 ? [white, black] : [black, white];
      yield () => {
        const moves = playComputers(...seats, opening, seededRandom(seed));
        const evaluations = evaluated(moves);
        return (['white', 'black'] as const).map((side, seat) => ({
          kind: 'computer',
          player: present(seats[seat], 'a computer in every seat'),
          moves: writeMoves(evaluations, side),
        }));
      };
    }
  for (const [person, { games }] of people.entries())
    for (const game of games)
      yield () => [{ kind: 'person', person, play: playsOf(game)[game.side] }];
}

async function judge(from: string, to: string, part: string): Promise<void> {
  const [mine, parts] = part.split('/').map(Number);
  const sample = await sampleIn(from);
  let index = 0;
  for (const next of work(sample))
    if (index++ % present(parts, 'how many parts') === mine)
      await appendFile(
        to,
        next()
          .map((judged) => `${JSON.stringify(judged)}\n`)
          .join('')
      );
}

function heldOut(judged: readonly Judged[]): AgreementSample {
  const people = new Map<number, WrittenPlay[]>();
  const computers: Partial<Record<ComputerPlayer, string[]>> = {};
  for (const one of judged) {
    if (one.kind === 'person')
      people.set(one.person, [...(people.get(one.person) ?? []), one.play]);
    if (one.kind === 'computer')
      computers[one.player] = [...(computers[one.player] ?? []), one.moves];
  }
  return {
    people: [...people.values()].filter(
      (plays) => plays.length === GAMES_PER_PERSON
    ),
    computers,
  };
}

async function fit(from: string): Promise<string> {
  const judged = (await readFile(from, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => judgedSchema.parse(JSON.parse(line)));
  await writeFile(FIXTURE, `${JSON.stringify(heldOut(judged), null, 2)}\n`);
  const singles = judged.flatMap((one) =>
    one.kind === 'single' ? [one.play] : []
  );
  return JSON.stringify(fitAgreementModel(singles), null, 2);
}

const CLOCKED_GAMES = 500;
const LONGEST_SECONDS = 36 ** 2 - 1;

function spentBy({ clocks, control }: SampledGame, seat: 0 | 1): string {
  const [base = 0, increment = 0] = control.split('+').map(Number);
  return clocks
    .filter((_, ply) => ply % 2 === seat)
    .map((left, turn, own) => {
      const before = turn === 0 ? base : (own[turn - 1] ?? 0) + increment;
      return Math.min(LONGEST_SECONDS, Math.max(0, before - left))
        .toString(36)
        .padStart(2, '0');
    })
    .join('');
}

async function clocks(from: string): Promise<string> {
  const { singles } = await sampleIn(from);
  const recorded = singles
    .filter(({ control }) => /^\d+\+\d+$/.test(control))
    .slice(0, CLOCKED_GAMES)
    .map((game) => {
      const [base, increment] = game.control.split('+').map(Number);
      const minutes = present(base, 'a starting time') / 60;
      return {
        control: `${minutes}+${increment}`,
        white: spentBy(game, 0),
        black: spentBy(game, 1),
      };
    });
  return JSON.stringify(recorded, null, 2);
}

const [command, from = '', to = '', part = '0/1'] = process.argv.slice(2);
if (command === 'sample') {
  await writeFile(to, JSON.stringify(await samplePgn(createReadStream(from))));
} else if (command === 'judge') {
  await judge(from, to, part);
} else if (command === 'fit') {
  process.stdout.write(`${await fit(from)}\n`);
} else if (command === 'clocks') {
  process.stdout.write(`${await clocks(from)}\n`);
} else {
  process.stderr.write(
    'sample <games.pgn> <sample.json> | judge <sample.json> <judged.jsonl> [part/parts] | fit <judged.jsonl> | clocks <sample.json>\n'
  );
  process.exitCode = 1;
}
