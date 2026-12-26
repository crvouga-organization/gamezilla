import { defineContext } from '@platform/solid-context-client/define-context';
import type { PuzzleFeedConfig } from '@product/game-puzzle-shared/puzzle-feed-config';
import type { Accessor } from 'solid-js';

export type PuzzleFeedConfigSetter = (
  next: PuzzleFeedConfig | ((prev: PuzzleFeedConfig) => PuzzleFeedConfig)
) => void;

export type PuzzleFeedState = {
  readonly config: Accessor<PuzzleFeedConfig>;
  readonly setConfig: PuzzleFeedConfigSetter;
  readonly poolReady: Accessor<boolean>;
  readonly configReady: Accessor<boolean>;
};

export const PuzzleFeedContext = defineContext<PuzzleFeedState>('PuzzleFeed');

export function usePuzzleFeedState(): PuzzleFeedState {
  return PuzzleFeedContext.use();
}
