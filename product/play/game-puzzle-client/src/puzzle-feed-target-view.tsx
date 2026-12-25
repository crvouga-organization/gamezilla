import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Quantity } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import type { PuzzleFeedMode } from '@product/game-puzzle-shared/feed-config';
import {
  clampPuzzleFeedAutoOffset,
  clampPuzzleFeedRating,
  PUZZLE_FEED_AUTO_OFFSET_MAX,
  PUZZLE_FEED_AUTO_OFFSET_MIN,
  PUZZLE_FEED_AUTO_OFFSET_STEP,
  PUZZLE_FEED_RATING_MAX,
  PUZZLE_FEED_RATING_MIN,
} from '@product/game-puzzle-shared/feed-config';
import { PUZZLE_RATING_DEFAULT } from '@product/game-puzzle-shared/rating';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PuzzleFeedSettingsModel } from './puzzle-play-screen-model';

const CUSTOM_RATING_STEP = 50;

type FeedProps = { readonly feed: PuzzleFeedSettingsModel };

function TargetMode(props: { readonly feed: FeedProps }): JSX.Element {
  const rating = (): string =>
    props.feed.feed.profileRating > 0
      ? String(props.feed.feed.profileRating)
      : String(PUZZLE_RATING_DEFAULT);
  const choose = (mode: PuzzleFeedMode): void =>
    props.feed.feed.onChange({ mode });
  return (
    <SetupChoice
      dataSet={{ testid: 'puzzle-rating' }}
      label={t`Puzzle rating`}
      value={props.feed.feed.config.mode}
      change={choose}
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

export function FeedTargetSummary(props: {
  readonly rating: number;
}): JSX.Element {
  return (
    <Narrative
      purpose="annotation"
      update="event"
      testId={Handles.chessPuzzleFeedTarget}
    >
      <Trans>Target rating: {props.rating}</Trans>
    </Narrative>
  );
}

function TargetStepper(props: { readonly feed: FeedProps }): JSX.Element {
  return (
    <Show
      when={props.feed.feed.config.mode === 'auto'}
      fallback={
        <Quantity
          meaning="rating"
          label={t`Fixed target rating`}
          value={props.feed.feed.config.customRating}
          onChange={(rating) =>
            props.feed.feed.onChange({
              customRating: clampPuzzleFeedRating(rating),
            })
          }
          min={PUZZLE_FEED_RATING_MIN}
          max={PUZZLE_FEED_RATING_MAX}
          step={CUSTOM_RATING_STEP}
          testId="chess-puzzle-feed-custom-rating"
        />
      }
    >
      <Section purpose="preference">
        <Quantity
          meaning="adjustment"
          label={t`Rating offset`}
          value={props.feed.feed.config.autoOffset}
          onChange={(offset) =>
            props.feed.feed.onChange({
              autoOffset: clampPuzzleFeedAutoOffset(offset),
            })
          }
          min={PUZZLE_FEED_AUTO_OFFSET_MIN}
          max={PUZZLE_FEED_AUTO_OFFSET_MAX}
          step={PUZZLE_FEED_AUTO_OFFSET_STEP}
          testId="chess-puzzle-feed-offset"
        />
        <FeedTargetSummary rating={props.feed.feed.target} />
      </Section>
    </Show>
  );
}

/**
 * The rating the feed aims at. Automatic follows the player's own rating
 * by an offset; custom is a fixed rating.
 */
export function PuzzleFeedTargetView(props: FeedProps): JSX.Element {
  return (
    <Section purpose="play">
      <TargetMode feed={props} />
      <TargetStepper feed={props} />
    </Section>
  );
}
