import { RefusedChangeNotice } from '@product/app-env-client/refused-change-notice';
import { savePuzzleFeedSettingsMutation } from '@product/game-puzzle-shared/save-puzzle-feed-settings-mutation';
import type { JSX } from '@solidjs/web';

const FEED_SETTINGS_CHANGES: readonly string[] = [
  savePuzzleFeedSettingsMutation.name,
];

/** Refused puzzle feed settings, inline under the feed bar that opens them. */
export function PuzzleFeedRefusedChangeNotice(): JSX.Element {
  return <RefusedChangeNotice mutations={FEED_SETTINGS_CHANGES} />;
}
