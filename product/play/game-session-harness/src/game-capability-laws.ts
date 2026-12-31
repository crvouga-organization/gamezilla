import { present } from '@platform/assert-shared/present';
import { validation } from '@platform/assert-shared/singleton';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { GameFrame } from '@platform/turn-game-shared/game-frame';
import type {
  GameRecordMetadata,
  GameRules,
  GameSide,
  GameWinner,
} from '@platform/turn-game-shared/game-rules';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { winningSides } from '@platform/turn-game-shared/game-winner';
import fc from 'fast-check';
import type { GameLaw } from './game-law-framework';
import { law } from './game-law-framework';
import { knownGamePositions, picks, same, walk } from './game-rules-walks';
import type { HarnessGame, TurnHarnessGame } from './harness-game';
import { isTurnHarnessGame } from './harness-game';
import { playedRulesOf, publicPosition } from './played-rules';
import {
  simulationEndingReasons,
  simulationRecordLaws,
} from './simulation-capability-laws';

const filled = (text: string | undefined): boolean =>
  text !== undefined && text.trim() !== '';

function knownTurnEndings(game: TurnHarnessGame): readonly string[] {
  const rules = playedRulesOf(game);
  const lines = [
    ['known victory', game.fixtures.firstSideVictory],
    ["draw by the game's rules", game.fixtures.drawByRules],
  ] as const;
  return lines.flatMap(([name, line]) =>
    line === undefined ? [] : [endingReason(rules, name, line)]
  );
}

function knownEndings(game: HarnessGame): readonly string[] {
  return [
    ...(isTurnHarnessGame(game) ? knownTurnEndings(game) : []),
    ...simulationEndingReasons(game),
  ];
}

function endingReason(
  rules: GameRules,
  name: string,
  line: readonly string[]
): string {
  let position = rules.initial();
  let history = '';
  const actions: string[] = [];
  for (const action of line) {
    const played = rules.play(position, action, history, actions);
    if (played === null) throw new Error(`the ${name}'s ${action} was refused`);
    actions.push(action);
    position = played.position;
    history = played.history;
    if (played.winner === null) continue;
    if (played.reason === null || played.reason.trim() === '')
      throw new Error(`the ${name} ends without a reason`);
    return played.reason;
  }
  throw new Error(`the ${name} never ends the game`);
}

const SIDES = ['white', 'black'] as const;
const sideName = (side: GameSide) => (side === 'white' ? 'first' : 'second');

type GamePresentation = HarnessGame['client']['presentation'];

export function gamePresentationLaws(game: HarnessGame): readonly GameLaw[] {
  return [...nameLaws(game), ...endingLaws(game), ...timeoutLaws(game)];
}

function nameLaws(game: HarnessGame): readonly GameLaw[] {
  const presentation = game.client.presentation;
  return [
    law(game, 'the game and each of its sides have a name of their own', () => {
      validation.ok(
        presentation !== undefined,
        'the game supplies no presentation'
      );
      const title = presentation.name();
      validation.ok(filled(title), 'the game has no name');
      validation.ok(
        title.charAt(0) === title.charAt(0).toUpperCase(),
        `the game's name "${title}" starts with a small letter`
      );
      const names = gameSides(game.shared.registration.rules).map((side) =>
        presentation.sideLabel(side)
      );
      validation.ok(names.every(filled), 'a side has no name');
      validation.ok(
        new Set(names).size === names.length,
        'seated sides share a name'
      );
    }),
  ];
}

function describeEnding(presentation: GamePresentation, reason: string): void {
  validation.ok(
    filled(presentation.endingDescription(reason)),
    `the ending "${reason}" has no description`
  );
  validation.ok(
    filled(presentation.endingLabel(reason)),
    `the ending "${reason}" has no label`
  );
}

function endingLaws(game: HarnessGame): readonly GameLaw[] {
  const presentation = game.client.presentation;
  return [
    law(game, 'every ending its rules reach is described and labelled', () => {
      for (const reason of knownEndings(game))
        describeEnding(presentation, reason);
      if (isTurnHarnessGame(game))
        assertProperty(
          `${game.label}: endings`,
          fc.property(picks, (drawn) => {
            const reason = walk(playedRulesOf(game), drawn).steps.at(
              -1
            )?.reason;
            if (reason !== undefined && reason !== null)
              describeEnding(presentation, reason);
          })
        );
    }),
    law(game, 'distinct endings keep descriptions of their own', () => {
      const byDescription = new Map<string, string>();
      for (const reason of new Set(knownEndings(game))) {
        const description = presentation.endingDescription(reason) ?? '';
        const earlier = byDescription.get(description);
        validation.ok(
          earlier === undefined,
          `the endings "${String(earlier)}" and "${reason}" are both described as "${description}"`
        );
        byDescription.set(description, reason);
      }
    }),
    law(game, 'a reason the game never gives has no description', () => {
      const unknown = `not an ending of ${game.label}`;
      const description = presentation.endingDescription(unknown);
      validation.ok(
        description === undefined,
        `the reason "${unknown}" is described as "${String(description)}"`
      );
    }),
  ];
}

function timeoutLaws(game: HarnessGame): readonly GameLaw[] {
  const presentation = game.client.presentation;
  return [
    ...(game.shared.capabilities.matchmaking?.clockChoices !== true &&
    !isTurnHarnessGame(game)
      ? []
      : [
          law(
            game,
            'a draw on time is described whichever side ran out',
            () => {
              for (const side of gameSides(game.shared.registration.rules))
                validation.ok(
                  filled(presentation.timeoutDrawDescription?.(side)),
                  `a draw on time against the ${sideName(side)} side has no description`
                );
            }
          ),
        ]),
    ...(!isTurnHarnessGame(game) ||
    game.fixtures.secondSideCannotWin === undefined
      ? []
      : [
          law(game, 'a draw on time names the side that ran out', () => {
            const [first, second] = SIDES.map((side) => {
              const description =
                presentation.timeoutDrawDescription?.(side) ?? '';
              validation.ok(
                description.includes(presentation.sideLabel(side)),
                `a draw on time against the ${sideName(side)} side ("${description}") does not name ${presentation.sideLabel(side)}`
              );
              return description;
            });
            validation.ok(
              first !== second,
              `a draw on time reads "${String(first)}" whichever side ran out`
            );
          }),
        ]),
  ];
}

type Finished = { readonly position: string; readonly winner: GameWinner };
type SimulationOf = HarnessGame['shared']['registration']['simulation'];

function lineFinish(
  rules: GameRules,
  line: readonly string[] | undefined
): Finished | undefined {
  if (line === undefined) return undefined;
  const before = line.slice(0, -1);
  const last = walkLine(rules, before);
  const played = rules.play(
    last.position,
    line.at(-1) ?? '',
    last.history,
    before
  );
  if (played?.winner == null) return undefined;
  return { position: publicPosition(played.position), winner: played.winner };
}

function turnFinishes(game: TurnHarnessGame): readonly Finished[] {
  const rules = playedRulesOf(game);
  return [game.fixtures.firstSideVictory, game.fixtures.drawByRules].flatMap(
    (line) => {
      const finish = lineFinish(rules, line);
      return finish === undefined ? [] : [finish];
    }
  );
}

function simulationFinish(
  simulation: SimulationOf,
  expectedPosition: string
): Finished | undefined {
  const state = simulation?.codec.decode(expectedPosition);
  if (state === undefined || state === null) return undefined;
  const result = present(simulation, 'simulation').result(state);
  if (result === null || result === undefined) return undefined;
  return { position: expectedPosition, winner: result.winner };
}

function simulationFinishes(game: HarnessGame): readonly Finished[] {
  const simulation = game.shared.registration.simulation;
  return (game.simulationFixtures?.examples ?? []).flatMap((example) => {
    const finish = simulationFinish(simulation, example.expectedPosition);
    return finish === undefined ? [] : [finish];
  });
}

function knownFinishes(game: HarnessGame): readonly Finished[] {
  const turn = isTurnHarnessGame(game) ? turnFinishes(game) : [];
  return [...turn, ...simulationFinishes(game)];
}

function framesSeats(
  frame: GameFrame<unknown>,
  sides: readonly GameSide[],
  position: string
): void {
  for (const side of sides) {
    const stat = frame.seats.stat(position, side);
    validation.ok(
      stat === null || (filled(stat.label) && filled(stat.value)),
      `the ${side} seat's figure is ${JSON.stringify(stat)}`
    );
    for (const committed of [[], sides])
      validation.ok(
        frame.seats.facts(position, side, committed).every(filled),
        `a fact of the ${side} seat is empty`
      );
    validation.ok(
      typeof frame.seats.out(position, side) === 'boolean',
      `whether the ${side} seat is out is not said`
    );
  }
  for (const viewer of [null, ...sides])
    for (const committed of [[], sides]) {
      const status = frame.turnStatus(position, viewer, committed, () => null);
      validation.ok(
        status === null || filled(status),
        `the turn line for ${String(viewer)} is empty`
      );
    }
}

function framesResult(
  frame: GameFrame<unknown>,
  sides: readonly GameSide[],
  finished: Finished
): void {
  const summary = frame.result(finished.position, finished.winner);
  const winners = winningSides(finished.winner, sides);
  const seated = summary.standings.map((standing) => standing.side);
  validation.ok(
    seated.length === sides.length &&
      sides.every((side) => seated.includes(side)),
    `the result lists ${seated.join(', ')}, not each of ${sides.join(', ')} once`
  );
  for (const standing of summary.standings) {
    const won = winners.includes(standing.side);
    validation.ok(
      Number.isInteger(standing.place) &&
        (won ? standing.place === 1 : standing.place > winners.length),
      `the ${standing.side} seat is placed ${String(standing.place)} in a game won by ${winners.join(', ')}`
    );
    validation.ok(
      standing.score === null || filled(standing.score),
      `the ${standing.side} seat's score is empty`
    );
  }
  validation.ok(
    summary.scoreLabel === null || filled(summary.scoreLabel),
    'the result names its score with nothing'
  );
}

export function gameFrameLaws(game: HarnessGame): readonly GameLaw[] {
  const frame = game.client.presentation?.frame;
  const sides = gameSides(game.shared.registration.rules);
  const finishes = () => knownFinishes(game);
  return [
    law(
      game,
      'the frame tells each seat and the turn in every position',
      () => {
        validation.ok(frame !== undefined, 'the game supplies no frame');
        for (const position of knownGamePositions(game))
          framesSeats(frame, sides, publicPosition(position));
        if (isTurnHarnessGame(game))
          assertProperty(
            `${game.label}: frame seats`,
            fc.property(picks, (drawn) => {
              for (const step of walk(playedRulesOf(game), drawn).steps)
                framesSeats(frame, sides, publicPosition(step.position));
            })
          );
      }
    ),
    law(game, 'a finished game lists each seat once, its winners first', () => {
      validation.ok(frame !== undefined, 'the game supplies no frame');
      for (const finished of finishes()) {
        framesResult(frame, sides, finished);
        framesResult(frame, sides, { ...finished, winner: 'draw' });
      }
      if (isTurnHarnessGame(game))
        assertProperty(
          `${game.label}: frame result`,
          fc.property(picks, (drawn) => {
            const last = walk(playedRulesOf(game), drawn).steps.at(-1);
            if (last?.winner != null)
              framesResult(frame, sides, {
                position: publicPosition(last.position),
                winner: last.winner,
              });
          })
        );
    }),
  ];
}

const CLOCKS = [
  {
    choice: '5+0',
    timeControl: { minutes: 5, incrementSeconds: 0, daysPerMove: 0 },
  },
  {
    choice: '3d',
    timeControl: { minutes: 3 * 24 * 60, incrementSeconds: 0, daysPerMove: 3 },
  },
] as const;

const username = fc.stringMatching(/^[a-z][a-z0-9]{2,11}$/);

export function gameRecordLaws(game: HarnessGame): readonly GameLaw[] {
  return [
    ...(isTurnHarnessGame(game) ? turnRecordLaws(game) : []),
    ...simulationRecordLaws(game),
  ];
}

type TurnHistory = NonNullable<
  TurnHarnessGame['shared']['turnGame']['capabilities']['history']
>;
type RecordReader = NonNullable<TurnHarnessGame['readRecord']>;
type Clock = (typeof CLOCKS)[number];

type RecordSubject = {
  readonly rules: GameRules;
  readonly history: TurnHistory;
  readonly read: RecordReader;
  readonly line: readonly string[];
  readonly labels: readonly string[];
};

function recordedOutcomes(game: TurnHarnessGame): fc.Arbitrary<GameWinner> {
  const sides = [...gameSides(game.shared.turnGame.rules)];
  const plain = fc.constantFrom(...sides, 'draw' as const);
  if (game.fixtures.sharedVictories === undefined) return plain;
  return fc.oneof(
    plain,
    fc.subarray(sides, { minLength: 2, maxLength: sides.length - 1 })
  );
}

function recordMetadata(
  people: readonly string[],
  outcome: GameWinner,
  clock: Clock
): GameRecordMetadata {
  return {
    participants: people.map((name) => ({ name, rating: null })),
    outcome,
    reason: outcome === 'draw' ? 'agreement' : 'resignation',
    timeControl: clock.timeControl,
  };
}

function checkRecordPeople(
  got: ReturnType<RecordReader>,
  people: readonly string[]
): void {
  const [first, second] = people;
  validation.ok(
    got.firstSide === first && got.secondSide === second,
    `the record names ${String(got.firstSide)} and ${String(got.secondSide)}, not ${first} and ${second}`
  );
  if (people.length > 2)
    validation.ok(
      JSON.stringify(got.participants) === JSON.stringify(people),
      'the record omits a declared participant'
    );
}

function checkRecordFacts(
  got: ReturnType<RecordReader>,
  outcome: GameWinner,
  clock: Clock,
  labels: readonly string[]
): void {
  validation.ok(
    same(got.result, outcome),
    `the record gives ${String(got.result)}, not ${String(outcome)}`
  );
  validation.ok(
    got.clockChoice === clock.choice,
    `the record gives the clock ${String(got.clockChoice)}, not ${clock.choice}`
  );
  validation.ok(
    JSON.stringify(got.moves) === JSON.stringify(labels),
    `the record's moves ${JSON.stringify(got.moves)} are not this game's ${JSON.stringify(labels)}`
  );
}

function checkGameRecord(
  subject: RecordSubject,
  people: readonly string[],
  outcome: GameWinner,
  clock: Clock
): void {
  const played = walkLine(subject.rules, subject.line);
  const metadata = recordMetadata(people, outcome, clock);
  const got = subject.read(
    subject.history.record(
      publicPosition(played.position),
      played.history,
      metadata
    )
  );
  checkRecordPeople(got, people);
  checkRecordFacts(got, outcome, clock, subject.labels);
}

function turnRecordLaws(game: TurnHarnessGame): readonly GameLaw[] {
  const history = game.shared.turnGame.capabilities.history;
  const read = game.readRecord;
  if (history === undefined || read === undefined) return [];
  const subject: RecordSubject = {
    rules: playedRulesOf(game),
    history,
    read,
    line: game.fixtures.firstSideVictory.slice(0, -1),
    labels: game.fixtures.firstSideVictoryLabels.slice(0, -1),
  };
  return [
    law(
      game,
      'the game record names both people, the result, the clock choice and every move of this game',
      () =>
        assertProperty(
          `${game.label}: game record`,
          fc.property(
            fc.uniqueArray(username, {
              minLength: gameSides(subject.rules).length,
              maxLength: gameSides(subject.rules).length,
            }),
            recordedOutcomes(game),
            fc.constantFrom(...CLOCKS),
            (people, outcome, clock) =>
              checkGameRecord(subject, people, outcome, clock)
          )
        )
    ),
  ];
}

function walkLine(rules: GameRules, line: readonly string[]) {
  let position = rules.initial();
  let history = '';
  const actions: string[] = [];
  for (const action of line) {
    const played = rules.play(position, action, history, actions);
    validation.ok(played !== null, `the known move ${action} was refused`);
    actions.push(action);
    position = present(played, 'played').position;
    history = present(played, 'played').history;
  }
  return { position, history };
}
