import type {
  PuzzleAutoAdvance,
  PuzzleFeedHistoryFilter,
} from '@product/game-puzzle-shared/feed-config';
import { Handles } from '@product/test-ids-shared/handles';
import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import type { JSX } from '@solidjs/web';
import type { PuzzleFeedSettingsModel } from './puzzle-play-screen-model';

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
  readonly title: JSX.Element;
  readonly choices: readonly FeedOption<Key>[];
  readonly selected: Key;
  readonly testId: (key: Key) => string;
  readonly onChoose: (key: Key) => void;
}): JSX.Element {
  return (
    <Choice
      purpose="preference"
      label={props.title}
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
      title={<Trans>Play history</Trans>}
      choices={HISTORY}
      selected={props.feed.config.historyFilter}
      testId={Handles.chessPuzzleFeedHistorySegment}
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
      title={<Trans>After solving</Trans>}
      choices={ADVANCE}
      selected={props.feed.config.autoAdvance}
      testId={Handles.chessPuzzleFeedAutoAdvanceSegment}
      onChoose={(autoAdvance) => props.feed.onChange({ autoAdvance })}
    />
  );
}
