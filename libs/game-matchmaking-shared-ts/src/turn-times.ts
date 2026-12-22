import type { MultiplayerGame } from './game-state';
import { encodeTurnTime } from './multiplayer-clock';

export function turnTimesAfterMove(
  before: MultiplayerGame,
  after: MultiplayerGame
): Pick<MultiplayerGame, 'turn_times'> {
  const reading = encodeTurnTime(before, after);
  return reading === undefined
    ? {}
    : { turn_times: `${before.turn_times ?? ''}${reading}` };
}

export function turnTimesSince(
  text: string | null | undefined,
  revision: number
): string | undefined {
  const unsaved = (text ?? '')
    .split(';')
    .filter((entry) => Number.parseInt(entry, 10) > revision);
  return unsaved.length === 0 ? undefined : `${unsaved.join(';')};`;
}
