import { present } from '@pkgs/assert-root-shared-ts/present';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { chosen, nextPick } from './draws';
import type { Table } from './table';
import { currentGame, personAt, seatedSides, WATCHER } from './table';
import type { Trial, Turn } from './table-play';
import { inputFor, isOffered, offersTo, openTurns } from './table-play';

export const TRICKS = [
  'watcher',
  'other side',
  'again',
  'early',
  'misspelled',
  'foreign',
  'repeated action',
  'earlier offer',
] as const;
export type Trick = (typeof TRICKS)[number];

const FOREIGN = [
  'e2e4',
  'e7e8q',
  '3',
  'c3',
  'c3:hit',
  'fleet:carrier@a1h',
  'salvo/a1+b2',
  'e4h',
  'pass',
  'swap:1.2',
  'swap:3',
  'play:h8=1.i8=2',
  'play:h8A.i8B',
  'accept',
  'pass:left',
  'QS',
  'qs',
  'moon:add',
  'claim:AS',
  '0',
  '-1',
  '99',
  ' ',
  '\n',
  '__proto__',
  'constructor',
  'x'.repeat(256),
] as const;

const SPELLINGS: readonly ((action: string) => string)[] = [
  (action) => `${action} `,
  (action) => ` ${action}`,
  (action) => action.toUpperCase(),
  (action) => action.toLowerCase(),
  (action) => `${action}0`,
  (action) => `0${action}`,
  (action) => action.slice(0, -1),
  (action) => action.slice(1),
  (action) => `${action}!`,
  (action) => [...action].reverse().join(''),
];

type Setting = {
  readonly turn: Turn;
  readonly action: string;
  readonly pick: number;
};

function setting(table: Table, pick: number): Setting | null {
  const turn = openTurns(table)[0] ?? {
    kind: 'move' as const,
    side: currentGame(table.state).turn,
  };
  const now = offersTo(table, turn.side);
  const offers = now.length > 0 ? now : [...table.seen];
  return offers.length === 0
    ? null
    : { turn, action: chosen(offers, pick), pick: nextPick(pick) };
}

function idleSide(table: Table, pick: number): GameSide | null {
  const waiting = new Set(openTurns(table).map(({ side }) => side));
  const idle = seatedSides(table).filter((side) => !waiting.has(side));
  return idle.length === 0 ? null : chosen(idle, pick);
}

function spelled(table: Table, trick: Trick, at: Setting): string | null {
  if (trick === 'foreign') return chosen(FOREIGN, at.pick);
  if (trick === 'misspelled') {
    const text = chosen(SPELLINGS, at.pick)(at.action);
    return text.length === 0 || text.length > 256 ? null : text;
  }
  if (trick === 'repeated action') return table.plies.at(-1)?.action ?? null;
  const now = new Set(offersTo(table, at.turn.side));
  const gone = [...table.seen].filter((action) => !now.has(action));
  return gone.length === 0 ? null : chosen(gone, at.pick);
}

function rewritten(table: Table, trick: Trick, at: Setting): Trial | null {
  const text = spelled(table, trick, at);
  if (text === null) return null;
  const running = openTurns(table).length > 0;
  const offered = running ? isOffered(table, at.turn, text) : false;
  return {
    kind: trick,
    person: personAt(table, at.turn.side),
    side: at.turn.side,
    input: inputFor(table, at.turn.kind, text),
    expected: offered === null ? 'either' : offered ? 'accepted' : 'refused',
  };
}

export function trial(table: Table, trick: Trick, pick: number): Trial | null {
  const at = setting(table, pick);
  if (at === null) return null;
  const { turn, action } = at;
  const refused = {
    kind: trick,
    side: turn.side,
    expected: 'refused',
  } as const;
  if (trick === 'watcher')
    return {
      ...refused,
      side: null,
      person: WATCHER,
      input: inputFor(table, turn.kind, action),
    };
  if (trick === 'early')
    return {
      ...refused,
      person: personAt(table, turn.side),
      input: inputFor(table, turn.kind, action, 1),
    };
  if (trick === 'again')
    return table.latest === null ? null : { ...refused, ...table.latest };
  if (trick !== 'other side') return rewritten(table, trick, at);
  const side = idleSide(table, at.pick);
  return side === null
    ? null
    : {
        ...refused,
        side,
        person: personAt(table, side),
        input: inputFor(table, turn.kind, action),
      };
}

export function mover(table: Table): GameSide {
  return present(
    table.plies.at(-1)?.side ?? undefined,
    'the last move was made by one side'
  );
}
