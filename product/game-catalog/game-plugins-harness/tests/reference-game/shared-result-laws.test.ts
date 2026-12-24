import { expect, test } from 'bun:test';
import type {
  ReadGameRecord,
  TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { fixedPlayers } from '@platform/turn-game-shared/game-frame';
import type {
  GameRecordMetadata,
  GameRules,
  GameWinner,
} from '@platform/turn-game-shared/game-rules';
import { present } from '../present-value';
import { COUNTING_RACE_FIXTURES } from './counting-race-fixtures';
import {
  COUNTING_RACE_CLIENT,
  COUNTING_RACE_RULES,
} from './counting-race-game';
import { definedWith, lawNames, refusals } from './faulty-game';

const SEATS_LAW = 'every turn and every result names the seats of the game';
const RECORD_LAW =
  'the game record names both people, the result, the clock choice and every move of this game';

type Kept = (outcome: GameWinner) => GameWinner;

const asGiven: Kept = (outcome) => outcome;

function clockOf({ timeControl }: GameRecordMetadata): string | null {
  if (timeControl === null) return null;
  const { daysPerMove, minutes, incrementSeconds } = timeControl;
  return daysPerMove > 0 ? `${daysPerMove}d` : `${minutes}+${incrementSeconds}`;
}

function recordsKeeping(kept: Kept) {
  const written: ReadGameRecord[] = [];
  return {
    record: (
      position: string,
      history: string,
      metadata: GameRecordMetadata
    ) => {
      const people = metadata.participants.map(({ name }) => name);
      written.push({
        firstSide: people[0] ?? null,
        secondSide: people[1] ?? null,
        participants: people,
        result: kept(present(metadata.outcome, 'the result')),
        clockChoice: clockOf(metadata),
        moves: COUNTING_RACE_RULES.moves(position, history, []).map(
          ({ label }) => label
        ),
      });
      return String(written.length - 1);
    },
    read: (record: string) => present(written[Number(record)], 'a record'),
  };
}

function matchedForThree(winner: GameWinner, kept = asGiven): TurnHarnessGame {
  const { record, read } = recordsKeeping(kept);
  const rules: GameRules = {
    ...COUNTING_RACE_RULES,
    sides: ['white', 'black', 'red'],
    play: (...turn) => {
      const played = COUNTING_RACE_RULES.play(...turn);
      return played?.winner ? { ...played, winner } : played;
    },
  };
  const line = COUNTING_RACE_FIXTURES.firstSideVictory;
  const { presentation } = COUNTING_RACE_CLIENT;
  return definedWith(
    {
      rules,
      capabilities: {
        'vs-human': {},
        matchmaking: {
          clockChoices: true,
          namespace: 'counting-race/',
          notice: { side: String, ending: String, timeoutDraw: String },
        },
        history: { record },
      },
    },
    {
      presentation: {
        ...presentation,
        frame: { ...presentation.frame, players: fixedPlayers(3) },
      },
    },
    {
      readRecord: read,
      fixtures: {
        ...COUNTING_RACE_FIXTURES,
        sharedVictories: { shared: line, alone: line },
      },
    }
  );
}

test.each<{ readonly winner: GameWinner }>([
  { winner: 'red' },
  { winner: 'draw' },
  { winner: ['white', 'red'] },
  { winner: ['red', 'black'] },
  { winner: ['white', 'black', 'red'] },
])('a matched game won by $winner keeps the seat law', ({ winner }) => {
  const game = matchedForThree(winner);
  expect(lawNames(game)).toContain(SEATS_LAW);
  expect(refusals(game).get(SEATS_LAW)).toBeUndefined();
});

test.each<{ readonly winner: GameWinner }>([
  { winner: 'blue' },
  { winner: [] },
  { winner: ['white', 'white'] },
  { winner: ['white', 'blue'] },
])('a matched game won by $winner is refused by the seat law', ({ winner }) => {
  expect(refusals(matchedForThree(winner)).get(SEATS_LAW)).toContain(
    'not seats of the game'
  );
});

test('a record that gives every shared victory in full keeps the record law', () => {
  const game = matchedForThree(['white', 'red']);
  expect(lawNames(game)).toContain(RECORD_LAW);
  expect(refusals(game).get(RECORD_LAW)).toBeUndefined();
});

test.each<{ readonly told: string; readonly kept: Kept }>([
  { told: 'draw', kept: (won) => (typeof won === 'string' ? won : 'draw') },
  {
    told: '(white|black)',
    kept: (won) => (typeof won === 'string' ? won : (won[0] ?? 'draw')),
  },
])(
  'a record telling a shared victory as $told is refused by the record law',
  ({ told, kept }) => {
    const refusal = refusals(matchedForThree(['white', 'red'], kept));
    expect(refusal.get(RECORD_LAW)).toMatch(
      new RegExp(`the record gives ${told}, not (white|black),(black|red)`)
    );
  }
);
