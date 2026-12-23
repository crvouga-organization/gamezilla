import {
  scriptedRandom,
  splitCommittedProposal,
} from '@libs/game-session-harness-ts/played-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import fc from 'fast-check';
import { chosen, drawsFrom, nextPick, pickBelow } from './draws';
import { configurationWords } from './option-words';
import type { Table } from './table';
import { currentGame, mustSend, PEOPLE, personAt, seatedSides } from './table';
import { inputFor, openTurns, tryOn } from './table-play';

const LINES = ['open', 'victory', 'draw', 'shared'] as const;
type Line = (typeof LINES)[number];

export type TableInput = {
  readonly options: readonly number[];
  readonly rotate: number;
  readonly deal: number;
  readonly line: Line;
  readonly ahead: number;
};

export const TABLE_INPUTS: fc.Arbitrary<JsonValue> = fc.record({
  options: fc.array(fc.nat({ max: 60 }), { maxLength: 4 }),
  rotate: fc.nat({ max: 3 }),
  deal: fc.nat({ max: 1_000_000 }),
  line: fc.constantFrom(...LINES),
  ahead: fc.nat({ max: 8 }),
});

const FIRST: TableInput = {
  options: [],
  rotate: 0,
  deal: 0,
  line: 'open',
  ahead: 0,
};

function isTableInput(value: unknown): value is TableInput {
  return typeof value === 'object' && value !== null && 'line' in value;
}

export function tableInput(value: unknown): TableInput {
  return isTableInput(value) ? value : FIRST;
}

const LONGEST_LINE = 120;

function knownLine(table: Table, line: Line): readonly string[] | undefined {
  const { fixtures } = table.game;
  const lines: Readonly<Record<Line, readonly string[] | undefined>> = {
    open: undefined,
    victory: fixtures.firstSideVictory,
    draw: fixtures.drawByRules,
    shared: fixtures.sharedVictories?.shared,
  };
  const known = lines[line];
  return known !== undefined && known.length <= LONGEST_LINE
    ? known
    : undefined;
}

function applyOptions(table: Table, options: readonly number[]): void {
  const { configuration } = table.room.rules;
  if (configuration === undefined) return;
  const words = configurationWords(table.game);
  for (const option of options) {
    const { fen } = currentGame(table.state);
    const choice = chosen(words, option);
    if (configuration.apply(fen, choice) === null) continue;
    mustSend(table, PEOPLE[0], { operation: 'rules', choice });
  }
  table.configured =
    configuration.restart(currentGame(table.state).fen) !==
    table.room.rules.initial();
}

function setupFor(table: Table, side: GameSide, deal: number): string | null {
  const { setup } = table.room.rules;
  if (setup === undefined) return null;
  const { fen } = currentGame(table.state);
  const known = table.game.fixtures.setups?.[side];
  if (deal === 0 && known !== undefined && setup.accept(known, fen) !== null)
    return known;
  return setup.random(drawsFrom(nextPick(deal) + side.length), fen);
}

function dealTo(table: Table, deal: number, start: () => void): void {
  const known = table.game.fixtures.knownDeal;
  table.random =
    deal === 0 && known !== undefined
      ? scriptedRandom(known.draws)
      : drawsFrom(deal);
  start();
  table.random = table.session.ports.random;
  for (const side of seatedSides(table)) {
    const setup = setupFor(table, side, deal);
    if (setup !== null)
      mustSend(table, personAt(table, side), { operation: 'setup', setup });
  }
}

function beginPlay(table: Table, deal: number): void {
  for (const side of seatedSides(table))
    mustSend(table, personAt(table, side), { operation: 'ready' });
  dealTo(table, deal, () => mustSend(table, PEOPLE[0], { operation: 'start' }));
}

export function agreeToRematch(table: Table, deal: number): void {
  const people = seatedSides(table).map((side) => personAt(table, side));
  const last = present(people.at(-1), 'the last person to agree');
  for (const person of people.slice(0, -1)) {
    mustSend(table, person, { operation: 'rematch' });
    assert.ok(
      currentGame(table.state).status !== 'active',
      'a rematch waits until everyone agrees'
    );
  }
  dealTo(table, deal, () => mustSend(table, last, { operation: 'rematch' }));
}

function followLine(table: Table, line: readonly string[]): void {
  for (const proposal of line) {
    const parts = splitCommittedProposal(proposal) ?? [proposal];
    for (const part of parts) {
      const turn = present(openTurns(table)[0], 'a known line stays in play');
      tryOn(table, {
        kind: 'known',
        person: personAt(table, turn.side),
        side: turn.side,
        input: inputFor(table, turn.kind, part),
        expected: 'accepted',
      });
    }
  }
}

export function seatEveryone(table: Table, input: TableInput): void {
  const sides = seatedSides(table);
  mustSend(table, PEOPLE[0], {
    operation: 'create',
    game: table.game.shared.id,
    mode: 'vs-human',
  });
  const line = knownLine(table, input.line);
  if (line === undefined) applyOptions(table, input.options);
  for (const [index, side] of sides.entries())
    if (index > 0)
      mustSend(table, present(PEOPLE[index], 'a person per seat'), {
        operation: 'claim',
        side,
      });
  const turns = pickBelow(sides.length, input.rotate);
  for (let turn = 0; turn < turns; turn += 1)
    mustSend(table, PEOPLE[0], { operation: 'swap' });
  beginPlay(table, line === undefined ? input.deal : 0);
  if (line !== undefined)
    followLine(table, line.slice(0, Math.max(0, line.length - input.ahead)));
  table.seen.clear();
}
