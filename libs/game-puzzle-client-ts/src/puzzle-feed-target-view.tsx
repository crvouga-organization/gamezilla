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
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Quantity } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PuzzleFeedSettingsModel } from './puzzle-play-screen-model';

const CUSTOM_RATING_STEP = 50;

type FeedProps = { readonly feed: PuzzleFeedSettingsModel };

function TargetMode(props: { readonly feed: FeedProps }): JSX.Element {
  const rating = (): string =>
    props.feed.feed.profileRating > 0
      ? String(props.feed.feed.profileRating)
      : '—';
  const choose = (mode: PuzzleFeedMode): void =>
    props.feed.feed.onChange({ mode });
  return (
    <Collection scope="topic" title={<Trans>Target rating</Trans>}>
      <Entry
        behavior="choose"
        title={<Trans>Automatic</Trans>}
        description={<Trans>Your rating ({rating()}), plus an offset.</Trans>}
        selected={props.feed.feed.config.mode === 'auto'}
        run={() => choose('auto')}
        dataSet={{ testid: Handles.chessPuzzleFeedModeSegment('auto') }}
      />
      <Entry
        behavior="choose"
        title={<Trans>Custom</Trans>}
        description={<Trans>A fixed rating you choose.</Trans>}
        selected={props.feed.feed.config.mode === 'custom'}
        run={() => choose('custom')}
        dataSet={{ testid: Handles.chessPuzzleFeedModeSegment('custom') }}
      />
    </Collection>
  );
}

export function FeedTargetSummary(props: {
  readonly rating: number;
}): JSX.Element {
  return (
    <Narrative purpose="annotation" testId={Handles.chessPuzzleFeedTarget}>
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
          label={t`Target rating`}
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
