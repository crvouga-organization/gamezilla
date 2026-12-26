import { t } from '@lingui/core/macro';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import type {
  PuzzleAutoAdvance,
  PuzzleFeedHistoryFilter,
} from '@product/game-puzzle-shared/puzzle-feed-config';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import type { PuzzleFeedSettingsModel } from './puzzle-feed-play-screen-model';

type FeedOption<Key extends string> = {
  readonly key: Key;
  readonly title: () => string;
};

const HISTORY: readonly FeedOption<PuzzleFeedHistoryFilter>[] = [
  {
    key: 'neverSeen',
    title: () => t`Unseen`,
  },
  {
    key: 'any',
    title: () => t`Any`,
  },
  {
    key: 'seen',
    title: () => t`Seen`,
  },
  {
    key: 'failed',
    title: () => t`Failed`,
  },
];

const ADVANCE: readonly FeedOption<PuzzleAutoAdvance>[] = [
  {
    key: 'off',
    title: () => t`Manual`,
  },
  {
    key: 'after1s',
    title: () => t`After 1 s`,
  },
  {
    key: 'immediate',
    title: () => t`Immediately`,
  },
];

function ChoiceRows<Key extends string>(props: {
  readonly title: string;
  readonly trigger: string;
  readonly choices: readonly FeedOption<Key>[];
  readonly selected: Key;
  readonly testId: (key: Key) => string;
  readonly onChoose: (key: Key) => void;
}): JSX.Element {
  return (
    <SetupChoice
      label={props.title}
      dataSet={{ testid: props.trigger }}
      value={props.selected}
      change={props.onChoose}
      options={props.choices.map((choice) => ({
        key: choice.key,
        label: choice.title(),
        testid: props.testId(choice.key),
      }))}
    />
  );
}

/** Which puzzles the feed draws from, by whether they were played. */
export function PuzzleFeedHistoryView(props: {
  readonly feed: PuzzleFeedSettingsModel;
}): JSX.Element {
  return (
    <ChoiceRows
      trigger="puzzle-history"
      title={t`Play history`}
      choices={HISTORY}
      selected={props.feed.config.historyFilter}
      testId={Handles.puzzleFeedHistorySegment}
      onChoose={(historyFilter) => props.feed.onChange({ historyFilter })}
    />
  );
}

/** What happens after a solve. */
export function PuzzleFeedAdvanceView(props: {
  readonly feed: PuzzleFeedSettingsModel;
}): JSX.Element {
  return (
    <ChoiceRows
      trigger="puzzle-advance"
      title={t`After solving`}
      choices={ADVANCE}
      selected={props.feed.config.autoAdvance}
      testId={Handles.puzzleFeedAutoAdvanceSegment}
      onChoose={(autoAdvance) => props.feed.onChange({ autoAdvance })}
    />
  );
}
