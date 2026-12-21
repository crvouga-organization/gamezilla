import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import {
  puzzleContentTopic,
  puzzlePlatformContentTopic,
} from './content-topic-map';
import { puzzleCatalogueTopic } from './puzzle-catalogue';

export const GAME_PUZZLE_PUBSUB_TOPICS: readonly Topic[] = [
  puzzleCatalogueTopic(),
  puzzleContentTopic,
  puzzlePlatformContentTopic,
];
