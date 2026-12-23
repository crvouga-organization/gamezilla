import { Handles } from '@product/test-ids-shared/handles';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  History,
  type SpaceDay,
  type SpaceRecord,
} from '@platform/ui-records-client/history';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Topics } from '@platform/ui-semantic-client/semantic-selection';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type SpaceActivityFilter = 'all' | 'people' | 'games';

export type SpaceActivityRow = SpaceRecord;
export type SpaceActivityDay = SpaceDay;
export type SpaceActivitySheetViewProps = {
  readonly days: readonly SpaceActivityDay[];
  readonly filter: SpaceActivityFilter;
  readonly onFilter: (filter: SpaceActivityFilter) => void;
  readonly earlier: number;
  readonly onShowEarlier: () => void;
  readonly onClose: () => void;
};

type SpaceActivityTimelineProps = {
  readonly days: readonly SpaceActivityDay[];
  readonly earlier: number;
  readonly onShowEarlier: () => void;
};

function SpaceActivityTimeline(props: SpaceActivityTimelineProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.days.length > 0}
      fallback={
        <Empty
          scope="section"
          subject="history"
          title={<Trans>Nothing here yet</Trans>}
          body={<Trans>What happens in this space shows up here.</Trans>}
        />
      }
    >
      <Section purpose="workflow">
        <History
          source="space"
          days={props.days}
          label={t`Everything that has happened in this space`}
          testId={Handles.spaceActivityList}
        />
        <Show when={props.earlier > 0}>
          <Action
            purpose="alternative"
            label={<Trans>Show earlier</Trans>}
            run={props.onShowEarlier}
            dataSet={{ testid: Handles.spaceActivityEarlier }}
          />
        </Show>
      </Section>
    </Show>
  );
}

/** The sheet that lists what has happened in a space, filtered by kind. */
export function SpaceActivitySheetView(
  props: SpaceActivitySheetViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Surface
      purpose="activity"
      visible
      title={t`Space activity`}
      onClose={props.onClose}
      closeDataSet={{ testid: Handles.spaceActivityClose }}
    >
      <Topics<SpaceActivityFilter>
        purpose="sections"
        label={t`Show`}
        testId={Handles.spaceActivityFilters}
        topics={[
          { value: 'all', label: t`All` },
          { value: 'people', label: t`People` },
          { value: 'games', label: t`Games` },
        ]}
        current={props.filter}
        choose={props.onFilter}
      >
        {() => (
          <Section purpose="members">
            <SpaceActivityTimeline
              days={props.days}
              earlier={props.earlier}
              onShowEarlier={props.onShowEarlier}
            />
          </Section>
        )}
      </Topics>
    </Surface>
  );
}
