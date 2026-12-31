import { present } from '@platform/assert-shared/present';
import { assert, validation } from '@platform/assert-shared/singleton';
import { assertProperty } from '@platform/property-shared/assert-property';
import type {
  GameRules,
  GameSide,
  GameWinner,
} from '@platform/turn-game-shared/game-rules';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { plainWinner } from '@platform/turn-game-shared/game-winner';
import {
  matchDrawn,
  matchedResult,
  matchWinners,
} from '@product/game-matchmaking-shared/match-winners';
import fc from 'fast-check';
import { type GameLaw, law, mustBe } from './game-law-framework';
import { offered, seat } from './game-rules-hands';
import { dealtHandsLaws, privateSetupLaws } from './game-rules-setup-laws';
import {
  draw,
  knownGamePositions,
  misspellings,
  picks,
  same,
  strangers,
  walk,
  walkLine,
} from './game-rules-walks';
import type { HarnessGame, TurnHarnessGame } from './harness-game';
import { playedRulesOf } from './played-rules';

function knownVictory(game: TurnHarnessGame): void {
  const rules = playedRulesOf(game);
  const victory = game.fixtures.firstSideVictory;
  let position = rules.initial();
  let history = '';
  const actions: string[] = [];
  for (const [index, action] of victory.entries()) {
    const played = mustBe(
      rules.play(position, action, history, actions),
      `the known move ${action} was refused`
    );
    const last = index === victory.length - 1;
    validation.ok(
      played.winner === (last ? 'white' : null),
      last ? 'the known victory did not win' : `${action} ended the game early`
    );
    actions.push(action);
    position = played.position;
    history = played.history;
  }
  for (const action of [
    ...rules.legal(position),
    ...victory,
    ...game.fixtures.refusedOpenings,
  ])
    validation.ok(
      rules.play(position, action, history, actions) === null,
      `a won game accepted ${action}`
    );
  validation.ok(
    rules.replay(actions, actions.length) === position,
    'replaying the known victory reached another position'
  );
}

function sideAfter(sides: readonly GameSide[], mover: GameSide): GameSide {
  assert.positiveInteger(sides.length, 'game must define at least one side');
  return present(
    sides[(sides.indexOf(mover) + 1) % sides.length],
    'the side after the mover'
  );
}

function takesTurns(game: TurnHarnessGame): void {
  const rules = playedRulesOf(game);
  assertProperty(
    `${game.label}: sides take turns`,
    fc.property(picks, (drawn) => {
      const played = walk(rules, drawn);
      let mover: GameSide = 'white';
      for (const [ply, step] of played.steps.entries()) {
        if (step.winner !== null) return;
        const other = sideAfter(gameSides(rules), mover);
        validation.ok(
          step.turn === other,
          `after ${mover}'s ${String(played.actions[ply])} at ply ${String(ply + 1)} it is ${String(step.turn)}'s turn, not ${other}'s`
        );
        mover = other;
      }
    })
  );
}

function duelRulesLaws(game: TurnHarnessGame): readonly GameLaw[] {
  const offered = game.shared.turnGame.capabilities;
  if (offered['vs-human'] === undefined && offered.matchmaking === undefined)
    return [];
  const rotating = game.shared.turnGame.rules.turnOrder !== 'rules';
  return [
    ...(rotating
      ? [
          law(
            game,
            'the first side moves first and every action passes the turn to the next declared side',
            () => takesTurns(game)
          ),
        ]
      : []),
    law(game, 'a side cannot win only where the game names a line to it', () =>
      cannotWinOnlyWhereKnown(game)
    ),
    law(game, 'every turn and every result names the seats of the game', () =>
      namesItsSeats(game)
    ),
  ];
}

function resultOfSeats(winner: GameWinner, sides: readonly GameSide[]) {
  if (typeof winner === 'string')
    return winner === 'draw' || sides.includes(winner);
  return (
    winner.length > 0 &&
    new Set(winner).size === winner.length &&
    winner.every((side) => sides.includes(side))
  );
}

function sidesWinning(winner: GameWinner, sides: readonly GameSide[]) {
  if (typeof winner !== 'string')
    return sides.filter((side) => winner.includes(side));
  return winner === 'draw' ? sides : sides.filter((side) => side === winner);
}

function namesItsWinners(
  winner: GameWinner,
  sides: readonly GameSide[]
): boolean {
  const result = matchedResult(winner, sides);
  const named = matchDrawn(result) ? sides : matchWinners(result);
  return same(named, sidesWinning(winner, sides));
}

function namesItsSeats(game: TurnHarnessGame): void {
  const rules = playedRulesOf(game);
  const sides = gameSides(rules);
  const matched = game.shared.turnGame.capabilities.matchmaking !== undefined;
  assertProperty(
    `${game.label}: turns and results name its seats`,
    fc.property(picks, (drawn) => {
      for (const step of walk(rules, drawn).steps) {
        validation.ok(
          sides.includes(step.turn),
          `the turn at ${step.position} goes to ${step.turn}, not a seat of the game`
        );
        if (step.winner === null) continue;
        validation.ok(
          resultOfSeats(step.winner, sides),
          `the result at ${step.position} names ${JSON.stringify(step.winner)}, not seats of the game`
        );
        validation.ok(
          !matched || namesItsWinners(step.winner, sides),
          `the matched result at ${step.position} does not name exactly the winners ${JSON.stringify(step.winner)}`
        );
      }
    })
  );
}

function cannotWinOnlyWhereKnown(game: TurnHarnessGame): void {
  const rules = playedRulesOf(game);
  const both = (position: string) =>
    gameSides(rules).every((side) => rules.canWin(position, side));
  validation.ok(
    both(rules.initial()),
    'a side cannot win from the starting position'
  );
  const line = game.fixtures.secondSideCannotWin;
  if (line !== undefined) {
    const end = rules.replay(line, line.length);
    validation.ok(
      !rules.canWin(end, 'black') && rules.canWin(end, 'white'),
      'the known line leaves the second side able to win, or the first not'
    );
    return;
  }
  assertProperty(
    `${game.label}: every side can win`,
    fc.property(picks, (drawn) => {
      for (const step of walk(rules, drawn).steps)
        validation.ok(
          step.winner !== null || both(step.position),
          `a side cannot win at ${step.position}, which the game names no line to`
        );
    })
  );
}

function drawnOnlyWhereKnown(game: TurnHarnessGame): void {
  const rules = playedRulesOf(game);
  const sides = gameSides(rules);
  const isDraw = (winner: GameWinner | null) =>
    winner !== null &&
    resultOfSeats(winner, sides) &&
    plainWinner(winner, sides) === 'draw';
  const line = game.fixtures.drawByRules;
  if (line !== undefined) {
    validation.ok(
      isDraw(walkLine(rules, line)),
      'the known line its rules draw does not draw'
    );
    return;
  }
  assertProperty(
    `${game.label}: never drawn by its rules`,
    fc.property(picks, (drawn) => {
      for (const step of walk(rules, drawn).steps)
        validation.ok(
          !isDraw(step.winner),
          `its rules drew at ${step.position}, which the game names no line to`
        );
    })
  );
}

function refusedOpeningsLaw(game: TurnHarnessGame, rules: GameRules): GameLaw {
  return law(game, 'the known refused openings are refused', () => {
    for (const action of game.fixtures.refusedOpenings) {
      validation.ok(
        rules.play(rules.initial(), action, '', []) === null,
        `the opening ${action} was accepted`
      );
      validation.ok(
        !rules.legal(rules.initial()).includes(action),
        `the opening ${action} is offered as legal`
      );
    }
  });
}

function victoryLaws(game: TurnHarnessGame, rules: GameRules): GameLaw[] {
  return [
    law(
      game,
      'the known victory finishes the game for the first side and nothing follows it',
      () => knownVictory(game)
    ),
    refusedOpeningsLaw(game, rules),
  ];
}

function recognitionLaw(
  game: TurnHarnessGame,
  rules: GameRules,
  others: readonly HarnessGame[]
): GameLaw {
  return law(
    game,
    'every position a game reaches is recognized as this game alone',
    () => {
      for (const other of others)
        for (const position of knownGamePositions(other))
          validation.ok(
            !rules.recognizes(position),
            `it claims ${other.label}'s ${position}`
          );
      assertProperty(
        `${game.label}: positions name one game`,
        fc.property(picks, (drawn) => {
          for (const position of [
            rules.initial(),
            ...walk(rules, drawn).steps.map((step) => step.position),
          ]) {
            validation.ok(
              rules.recognizes(position),
              `${position} is not recognized`
            );
            for (const other of others)
              validation.ok(
                !other.shared.registration.rules.recognizes(position),
                `${other.label} claims ${position}`
              );
          }
        })
      );
    }
  );
}

function replayLaws(game: TurnHarnessGame, rules: GameRules): GameLaw[] {
  return [
    law(
      game,
      'replaying the accepted actions reproduces every position, deterministically',
      () =>
        assertProperty(
          `${game.label}: replay`,
          fc.property(picks, (drawn) => {
            const first = walk(rules, drawn);
            validation.ok(
              same(walk(rules, drawn), first),
              'the same actions played differently'
            );
            validation.ok(
              rules.replay(first.actions, 0) === rules.initial(),
              'replaying nothing is not the start'
            );
            for (const [ply, step] of first.steps.entries())
              validation.ok(
                rules.replay(first.actions, ply + 1) === step.position,
                `replay to ply ${ply + 1} reached another position`
              );
          })
        )
    ),
    law(
      game,
      'the moves shown are the accepted actions, labelled as they were played',
      () =>
        assertProperty(
          `${game.label}: moves`,
          fc.property(picks, (drawn) => {
            const played = walk(rules, drawn);
            const moves = rules.moves(
              played.position,
              played.history,
              played.actions
            );
            validation.ok(
              same(
                moves.map((move) => [move.label, move.before, move.after]),
                played.steps.map((step, ply) => [
                  step.label,
                  played.steps[ply - 1]?.position ?? rules.initial(),
                  step.position,
                ])
              ),
              'the moves shown differ from the moves played'
            );
          })
        )
    ),
  ];
}

function authorityLaw(game: TurnHarnessGame, rules: GameRules): GameLaw {
  return law(
    game,
    'only a legal action is accepted, and a finished game accepts none',
    () =>
      assertProperty(
        `${game.label}: authority`,
        fc.property(
          picks,
          fc.array(strangers, { maxLength: 8 }),
          (drawn, sent) => {
            const played = walk(rules, drawn);
            const legal = [...rules.legal(played.position)];
            const finished = played.steps.at(-1)?.winner != null;
            const history = Object.freeze([...played.actions]);
            const near =
              game.shared.turnGame.rules.hands === undefined
                ? misspellings(legal)
                : [];
            for (const action of [...sent, ...near, ...(finished ? legal : [])])
              validation.ok(
                (rules.play(
                  played.position,
                  action,
                  played.history,
                  history
                ) !==
                  null) ===
                  (!finished && legal.includes(action)),
                `${action} was ${finished ? 'accepted after the game finished' : 'accepted against its legality'} at ${played.position}`
              );
            validation.ok(
              same(rules.legal(played.position), legal) &&
                rules.replay(history, history.length) === played.position,
              'attempted actions changed the starting position or legal choices'
            );
          }
        )
      )
  );
}

function automationLaw(game: TurnHarnessGame, rules: GameRules): GameLaw {
  return law(
    game,
    'the automated participant only ever chooses a legal action',
    () =>
      assertProperty(
        `${game.label}: automation`,
        fc.property(picks, draw, (drawn, r) => {
          const { position, steps } = walk(rules, drawn);
          if (steps.at(-1)?.winner != null) return;
          const legal = rules.legal(position);
          const own = seat(game, position);
          const chosen = game.shared.automation.turns.choose(
            own.position,
            () => r,
            own.hand
          );
          validation.ok(
            legal.length === 0
              ? chosen === null
              : chosen !== null &&
                  offered(
                    game,
                    { rules, position },
                    chosen,
                    () =>
                      rules.play(
                        position,
                        chosen,
                        '',
                        walk(rules, drawn).actions
                      ) !== null
                  ),
            `the automated participant chose ${String(chosen)} at ${position}`
          );
        })
      )
  );
}

export function gameRulesLaws(
  game: TurnHarnessGame,
  others: readonly HarnessGame[]
): readonly GameLaw[] {
  const rules = playedRulesOf(game);
  return [
    ...victoryLaws(game, rules),
    recognitionLaw(game, rules, others),
    ...replayLaws(game, rules),
    authorityLaw(game, rules),
    ...duelRulesLaws(game),
    ...privateSetupLaws(game),
    ...dealtHandsLaws(game),
    law(game, 'its rules draw it only where the game names a line to it', () =>
      drawnOnlyWhereKnown(game)
    ),
    automationLaw(game, rules),
  ];
}
