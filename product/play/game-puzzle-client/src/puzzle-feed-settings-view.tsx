import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Loading,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import {
  PuzzleFeedAdvanceView,
  PuzzleFeedHistoryView,
} from './puzzle-feed-choice-views';
import {
  FeedTargetSummary,
  PuzzleFeedTargetView,
} from './puzzle-feed-target-view';
import { PuzzleFeedThemesView } from './puzzle-feed-themes-view';
import type { PuzzleFeedSettingsModel } from './puzzle-play-screen-model';

/**
 * What the feed serves, settings saved as they change, and
 * how many puzzles fit. Customizing is for accounts; a guest is told how
 * to get one instead.
 */
export function PuzzleFeedSettingsView(props: {
  readonly feed: PuzzleFeedSettingsModel;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.feed.status === 'locked' && props.feed.denial} keyed>
        {(denial) => (
          <Section purpose="preference">
            <FeedTargetSummary rating={props.feed.target} />
            <Restriction denial={denial} scope="task" />
          </Section>
        )}
      </Match>
      <Match when={props.feed.status === 'loading'}>
        <Loading scope="section" />
      </Match>
      <Match when={props.feed.status === 'ready'}>
        <Section purpose="directory">
          <Narrative purpose="metadata" testId={Handles.chessPuzzleFeedPool}>
            <Trans>
              {props.feed.matched} matching · {props.feed.total} local puzzles
            </Trans>
          </Narrative>
          <PuzzleFeedTargetView feed={props.feed} />
          <PuzzleFeedHistoryView feed={props.feed} />
          <Details
            purpose="alternatives"
            title={t`More puzzle settings`}
            toggleTestId="puzzle-more-settings"
          >
            <Show when={props.feed.themes !== null}>
              <PuzzleFeedThemesView feed={props.feed} />
            </Show>
            <PuzzleFeedAdvanceView feed={props.feed} />
          </Details>
        </Section>
      </Match>
    </Switch>
  );
}
