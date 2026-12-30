import { present } from '@platform/assert-shared/present';
import { validation } from '@platform/assert-shared/singleton';
import { assertProperty } from '@platform/property-shared/assert-property';
import type {
  GameRecordMetadata,
  GameSide,
} from '@platform/turn-game-shared/game-rules';
import fc from 'fast-check';
import type { GameLaw } from './game-law-framework';
import { law } from './game-law-framework';
import type { HarnessGame } from './harness-game';

export function simulationEndingReasons(game: HarnessGame): readonly string[] {
  const simulation = game.shared.registration.simulation;
  if (simulation === undefined) return [];
  validation.ok(
    game.simulationFixtures !== undefined,
    'simulation examples are missing'
  );
  return present(
    game.simulationFixtures,
    'game.simulationFixtures'
  ).examples.flatMap((example) => {
    const state = simulation.codec.decode(example.expectedPosition);
    validation.ok(
      state !== null,
      'a simulation expected position cannot be decoded'
    );
    const result = simulation.result(state);
    if (result === null) return [];
    validation.ok(
      result.reason.trim() !== '',
      'a simulation ending has no reason'
    );
    return [result.reason];
  });
}

export function simulationRecordLaws(game: HarnessGame): readonly GameLaw[] {
  if (game.shared.registration.simulation === undefined) return [];
  const history = game.shared.capabilities.history;
  const read = game.readRecord;
  if (history === undefined || read === undefined) return [];
  const examples = game.simulationFixtures?.examples;
  validation.ok(
    examples !== undefined && examples.length > 0,
    'simulation record examples are missing'
  );
  const name = fc.stringMatching(/^[a-z][a-z0-9]{2,11}$/);
  return [
    law(
      game,
      'a live result record preserves its people and outcome without a fabricated clock',
      () => {
        assertProperty(
          `${game.label}: live result record`,
          fc.property(
            fc.tuple(name, name).filter(([first, second]) => first !== second),
            fc.constantFrom<GameSide | 'draw'>('white', 'black', 'draw'),
            fc.constantFrom(...present(examples, 'examples')),
            ([first, second], outcome, example) => {
              const metadata: GameRecordMetadata = {
                participants: [
                  { name: first, rating: null },
                  { name: second, rating: null },
                ],
                outcome,
                reason: outcome === 'draw' ? 'agreement' : 'resignation',
                timeControl: null,
              };
              const record = read(
                history.record(example.initialPosition, '', metadata)
              );
              validation.ok(
                record.firstSide === first && record.secondSide === second,
                'the live record changes its participants'
              );
              validation.ok(
                record.result === outcome,
                'the live record changes its result'
              );
              validation.ok(
                record.clockChoice === null,
                'the live record invents a clock'
              );
            }
          )
        );
      }
    ),
  ];
}
