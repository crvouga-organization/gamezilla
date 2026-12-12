import type {
  PuzzleAutoAdvance,
  PuzzleFeedHistoryFilter,
} from '@libs/game-puzzle-shared-ts/feed-config';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {ChipGroup} from '@pkgs/ui-root-client-ts/chip-group';
import type { JSX } from '@solidjs/web';
import type { PuzzleFeedSettingsModel } from './puzzle-play-screen-model';

type Choice<Key extends string> = {
  readonly key: Key;
  readonly title: () => JSX.Element;
};

const HISTORY: readonly Choice<PuzzleFeedHistoryFilter>[] = [
  {
    key: 'neverSeen',
    title: () => <Trans>Unseen</Trans>,
  },
  {
    key: 'any',
    title: () => <Trans>Any</Trans>,
  },
  {
    key: 'seen',
    title: () => <Trans>Seen</Trans>,
  },
  {
    key: 'failed',
    title: () => <Trans>Failed</Trans>,
  },
];

const ADVANCE: readonly Choice<PuzzleAutoAdvance>[] = [
  {
    key: 'off',
    title: () => <Trans>Manual</Trans>,
  },
  {
    key: 'after1s',
    title: () => <Trans>After 1 s</Trans>,
  },
  {
    key: 'immediate',
    title: () => <Trans>Immediately</Trans>,
  },
];

function ChoiceRows<Key extends string>(props: {
  readonly title: JSX.Element;
  readonly choices: readonly Choice<Key>[];
  readonly selected: Key;
  readonly testId: (key: Key) => string;
  readonly onChoose: (key: Key) => void;
}): JSX.Element {
  return (
    <ChipGroup label={props.title} selected={props.selected} onSelect={props.onChoose}
    options={props.choices.map(choice=>({key:choice.key,label:choice.title(),testid:props.testId(choice.key)}))} />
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
