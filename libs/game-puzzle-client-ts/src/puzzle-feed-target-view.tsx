import type { PuzzleFeedMode } from '@libs/game-puzzle-shared-ts/feed-config';
import {
  clampPuzzleFeedAutoOffset,
  clampPuzzleFeedRating,
  PUZZLE_FEED_AUTO_OFFSET_MAX,
  PUZZLE_FEED_AUTO_OFFSET_MIN,
  PUZZLE_FEED_AUTO_OFFSET_STEP,
  PUZZLE_FEED_RATING_MAX,
  PUZZLE_FEED_RATING_MIN,
} from '@libs/game-puzzle-shared-ts/feed-config';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { ChipGroup } from '@pkgs/ui-root-client-ts/chip-group';
import { NumberStepper } from '@pkgs/ui-root-client-ts/number-stepper';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { P } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PuzzleFeedSettingsModel } from './puzzle-play-screen-model';

const CUSTOM_RATING_STEP = 50;

type FeedProps = { readonly feed: PuzzleFeedSettingsModel };

function TargetMode(props: FeedProps): JSX.Element {
  const rating = (): string =>
    props.feed.profileRating > 0 ? String(props.feed.profileRating) : '—';
  const choose = (mode: PuzzleFeedMode): void => props.feed.onChange({ mode });
  return (
    <ChipGroup
      label={<Trans>Rating</Trans>}
      selected={props.feed.config.mode}
      onSelect={choose}
      options={[
        {
          key: 'auto',
          label: t`Automatic (${rating()})`,
          testid: Handles.chessPuzzleFeedModeSegment('auto'),
        },
        {
          key: 'custom',
          label: t`Custom`,
          testid: Handles.chessPuzzleFeedModeSegment('custom'),
        },
      ]}
    />
  );
}

function TargetStepper(props: FeedProps): JSX.Element {
  return (
    <Show
      when={props.feed.config.mode === 'auto'}
      fallback={
        <NumberStepper
          label={t`Target rating`}
          value={props.feed.config.customRating}
          onChange={(rating) =>
            props.feed.onChange({ customRating: clampPuzzleFeedRating(rating) })
          }
          min={PUZZLE_FEED_RATING_MIN}
          max={PUZZLE_FEED_RATING_MAX}
          step={CUSTOM_RATING_STEP}
          dataSet={{ testid: 'chess-puzzle-feed-custom-rating' }}
        />
      }
    >
      <StackVertical gap="sm">
        <NumberStepper
          label={t`Rating offset`}
          value={props.feed.config.autoOffset}
          onChange={(offset) =>
            props.feed.onChange({
              autoOffset: clampPuzzleFeedAutoOffset(offset),
            })
          }
          min={PUZZLE_FEED_AUTO_OFFSET_MIN}
          max={PUZZLE_FEED_AUTO_OFFSET_MAX}
          step={PUZZLE_FEED_AUTO_OFFSET_STEP}
          dataSet={{ testid: 'chess-puzzle-feed-offset' }}
        />
        <P variant="caption" testId={Handles.chessPuzzleFeedTarget}>
          <Trans>Target rating: {props.feed.target}</Trans>
        </P>
      </StackVertical>
    </Show>
  );
}

/**
 * The rating the feed aims at. Automatic follows the player's own rating
 * by an offset; custom is a fixed rating.
 */
export function PuzzleFeedTargetView(props: FeedProps): JSX.Element {
  return (
    <StackVertical gap="sm">
      <TargetMode {...props} />
      <TargetStepper {...props} />
    </StackVertical>
  );
}
