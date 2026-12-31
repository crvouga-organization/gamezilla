import { finishedMatchOf } from '@product/game-matchmaking-shared/profile-match-standings';
import type { Row } from './finished-game-summary';

export function ratedMatches(rows: readonly Row[]) {
  return rows.filter((row) => row['stakes'] === 'rated').map(finishedMatchOf);
}
