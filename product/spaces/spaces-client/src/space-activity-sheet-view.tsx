import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section, Topics } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';
import {
  History,
  type SpaceDay,
  type SpaceRecord,
} from '@product/ui-records-client/history';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';

export type SpaceActivityFilter = 'all' | 'people' | 'games';

export type SpaceActivityRow = SpaceRecord;
export type SpaceActivityDay = SpaceDay;
export type SpaceActivitySheetViewProps = {
  readonly visible?: boolean | undefined;
  readonly days: readonly SpaceActivityDay[];
  readonly filter: SpaceActivityFilter;
  readonly onFilter: (filter: SpaceActivityFilter) => void;
  readonly earlier: number;
  readonly onShowEarlier: () => void;
  readonly onClose: () => void;
};

type SpaceActivityTimelineProps = Pick<
  SpaceActivitySheetViewProps,
  'filter' | 'days' | 'earlier' | 'onShowEarlier'
>;

function SpaceActivityTimeline(props: SpaceActivityTimelineProps): JSX.Element {
  const { t } = useLingui();
  const words = createMemo(() => {
    if (props.filter === 'games')
      return {
        label: t`Game activity`,
        title: t`No game activity yet`,
        body: t`Game choices, moves and results show up here.`,
      };
    if (props.filter === 'people')
      return {
        label: t`People and space changes`,
        title: t`No updates about people yet`,
        body: t`You’ll see when people join or leave this space.`,
      };
    return {
      label: t`Everything that has happened in this space`,
      title: t`Nothing here yet`,
      body: t`What happens in this space shows up here.`,
    };
  });
  return (
    <Show
      when={props.days.length > 0}
      fallback={
        <Empty
          scope="section"
          announce
          subject="history"
          title={words().title}
          body={words().body}
        />
      }
    >
      <Section purpose="workflow">
        <History
          source="space"
          days={props.days}
          label={words().label}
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
      visible={props.visible !== false}
      title={t`Space activity`}
      onClose={props.onClose}
      closeDataSet={{ testid: Handles.spaceActivityClose }}
    >
      <Topics<SpaceActivityFilter>
        purpose="sections"
        label={t`Filter space activity`}
        testId={Handles.spaceActivityFilters}
        topics={[
          { value: 'all', label: t`All` },
          { value: 'people', label: t`People` },
          { value: 'games', label: t`Games` },
        ]}
        current={props.filter}
        choose={props.onFilter}
      >
        {(filter) => (
          <Section purpose="members">
            <SpaceActivityTimeline
              filter={filter}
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
