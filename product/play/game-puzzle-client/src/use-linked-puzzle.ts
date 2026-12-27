import {
  dailyDayOf,
  dailyPuzzleIdOf,
} from '@platform/turn-game-shared/daily-puzzles';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import {
  dailyNumberOfParam,
  LINKED_DAILY_PARAM,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { PuzzlePlayAttr } from '@product/game-puzzle-shared/play-attr';
import { LINKED_PUZZLE_PARAM } from '@product/game-puzzle-shared/puzzle-link';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { PUZZLE_SCREEN } from './puzzle-screens';
import { isUnfinishedPuzzleStatus } from './use-puzzle-feed-player-handlers';

export function useLinkedPuzzle() {
  const params = useLocalSearchParams<{
    puzzle?: string | undefined;
    daily?: string | undefined;
  }>();
  const schedule = usePuzzleGame().game.puzzles.daily;
  const roomId = useSpaceRoomSelector(PuzzlePlayAttr.puzzleId.from);
  const status = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  const source = useSpaceRoomSelector(PuzzlePlayAttr.sourceScreen.from);
  return createMemo(() => {
    const id = params()[LINKED_PUZZLE_PARAM];
    if (!id) return null;
    const number = dailyNumberOfParam(params()[LINKED_DAILY_PARAM]);
    const daily =
      id === roomId() && isUnfinishedPuzzleStatus(status())
        ? source() === PUZZLE_SCREEN.daily
        : schedule !== undefined &&
          number !== null &&
          dailyPuzzleIdOf(schedule, dailyDayOf(number)) === id;
    return {
      id,
      screen: daily ? PUZZLE_SCREEN.daily : PUZZLE_SCREEN.puzzleFeed,
    };
  });
}
