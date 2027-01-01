import type {
  GamePositionRules,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import * as z from 'zod';
import type { Tournament } from './space-tournament';

export const tournamentOptions = z.array(z.string().min(1).max(128)).max(32);

export function tournamentPosition(
  definition: GamePositionRules,
  initial: string,
  options: readonly string[],
  seed?: string
): string | null {
  const configuration = definition.configuration;
  if (!configuration || !tournamentOptions.safeParse(options).success)
    return null;
  try {
    if (!definition.recognizes(initial)) return null;
    let position = initial;
    for (const option of options) {
      const next = configuration.apply(position, option, seed);
      if (next === null || !definition.recognizes(next)) return null;
      position = next;
    }
    return definition.cooperative?.(position) ? null : position;
  } catch {
    return null;
  }
}

export function tournamentRulesAvailable(
  rules: TurnGames,
  entry: Pick<Tournament, 'game' | 'options'>
) {
  if (!rules.offers(entry.game, 'vs-human')) return false;
  if (entry.options === undefined) return true;
  const definition = rules.byId(entry.game);
  return (
    tournamentPosition(definition, definition.initial(), entry.options) !== null
  );
}
