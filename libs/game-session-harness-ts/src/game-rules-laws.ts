import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import type {
  GameRules,
  GameSide,
  GameWinner,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { gameSides, plainWinner } from '@pkgs/turn-game-shared-ts/game-rules';
import fc from 'fast-check';
import { type GameLaw, law, must, mustBe } from './game-law-framework';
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
    must({
      holds: played.winner === (last ? 'white' : null),
      problem: last
        ? 'the known victory did not win'
        : `${action} ended the game early`,
    });
    actions.push(action);
    position = played.position;
    history = played.history;
  }
  for (const action of [
    ...rules.legal(position),
    ...victory,
    ...game.fixtures.refusedOpenings,
  ])
    must({
      holds: rules.play(position, action, history, actions) === null,
      problem: `a won game accepted ${action}`,
    });
  must({
    holds: rules.replay(actions, actions.length) === position,
    problem: 'replaying the known victory reached another position',
  });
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
        must({
          holds: step.turn === other,
          problem: `after ${mover}'s ${played.actions[ply]} at ply ${ply + 1} it is ${step.turn}'s turn, not ${other}'s`,
        });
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

function namesItsSeats(game: TurnHarnessGame): void {
  const rules = playedRulesOf(game);
  const sides = gameSides(rules);
  const matched = game.shared.turnGame.capabilities.matchmaking !== undefined;
  assertProperty(
    `${game.label}: turns and results name its seats`,
    fc.property(picks, (drawn) => {
      for (const step of walk(rules, drawn).steps) {
        must({
          holds: sides.includes(step.turn),
          problem: `the turn at ${step.position} goes to ${step.turn}, not a seat of the game`,
        });
        if (step.winner === null) continue;
        must({
          holds: resultOfSeats(step.winner, sides),
          problem: `the result at ${step.position} names ${JSON.stringify(step.winner)}, not seats of the game`,
        });
        must({
          holds:
            !matched || typeof plainWinner(step.winner, sides) === 'string',
          problem: `the matched result at ${step.position} has several winners`,
        });
      }
    })
  );
}

function cannotWinOnlyWhereKnown(game: TurnHarnessGame): void {
  const rules = playedRulesOf(game);
  const both = (position: string) =>
    gameSides(rules).every((side) => rules.canWin(position, side));
  must({
    holds: both(rules.initial()),
    problem: 'a side cannot win from the starting position',
  });
  const line = game.fixtures.secondSideCannotWin;
  if (line !== undefined) {
    const end = rules.replay(line, line.length);
    must({
      holds: !rules.canWin(end, 'black') && rules.canWin(end, 'white'),
      problem:
        'the known line leaves the second side able to win, or the first not',
    });
    return;
  }
  assertProperty(
    `${game.label}: every side can win`,
    fc.property(picks, (drawn) => {
      for (const step of walk(rules, drawn).steps)
        must({
          holds: step.winner !== null || both(step.position),
          problem: `a side cannot win at ${step.position}, which the game names no line to`,
        });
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
    must({
      holds: isDraw(walkLine(rules, line)),
      problem: 'the known line its rules draw does not draw',
    });
    return;
  }
  assertProperty(
    `${game.label}: never drawn by its rules`,
    fc.property(picks, (drawn) => {
      for (const step of walk(rules, drawn).steps)
        must({
          holds: !isDraw(step.winner),
          problem: `its rules drew at ${step.position}, which the game names no line to`,
        });
    })
  );
}

function refusedOpeningsLaw(game: TurnHarnessGame, rules: GameRules): GameLaw {
  return law(game, 'the known refused openings are refused', () => {
    for (const action of game.fixtures.refusedOpenings) {
      must({
        holds: rules.play(rules.initial(), action, '', []) === null,
        problem: `the opening ${action} was accepted`,
      });
      must({
        holds: !rules.legal(rules.initial()).includes(action),
        problem: `the opening ${action} is offered as legal`,
      });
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
          must({
            holds: !rules.recognizes(position),
            problem: `it claims ${other.label}'s ${position}`,
          });
      assertProperty(
        `${game.label}: positions name one game`,
        fc.property(picks, (drawn) => {
          for (const position of [
            rules.initial(),
            ...walk(rules, drawn).steps.map((step) => step.position),
          ]) {
            must({
              holds: rules.recognizes(position),
              problem: `${position} is not recognized`,
            });
            for (const other of others)
              must({
                holds: !other.shared.registration.rules.recognizes(position),
                problem: `${other.label} claims ${position}`,
              });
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
            must({
              holds: same(walk(rules, drawn), first),
              problem: 'the same actions played differently',
            });
            must({
              holds: rules.replay(first.actions, 0) === rules.initial(),
              problem: 'replaying nothing is not the start',
            });
            for (const [ply, step] of first.steps.entries())
              must({
                holds: rules.replay(first.actions, ply + 1) === step.position,
                problem: `replay to ply ${ply + 1} reached another position`,
              });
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
            must({
              holds: same(
                moves.map((move) => [move.label, move.before, move.after]),
                played.steps.map((step, ply) => [
                  step.label,
                  played.steps[ply - 1]?.position ?? rules.initial(),
                  step.position,
                ])
              ),
              problem: 'the moves shown differ from the moves played',
            });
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
              must({
                holds:
                  (rules.play(
                    played.position,
                    action,
                    played.history,
                    history
                  ) !==
                    null) ===
                  (!finished && legal.includes(action)),
                problem: `${action} was ${finished ? 'accepted after the game finished' : 'accepted against its legality'} at ${played.position}`,
              });
            must({
              holds:
                same(rules.legal(played.position), legal) &&
                rules.replay(history, history.length) === played.position,
              problem:
                'attempted actions changed the starting position or legal choices',
            });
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
          must({
            holds:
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
            problem: `the automated participant chose ${String(chosen)} at ${position}`,
          });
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
