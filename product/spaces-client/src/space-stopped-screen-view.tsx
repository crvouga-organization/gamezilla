import { Handles } from '@product/test-ids-shared/handles';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { ClosedSpace } from '@platform/space-ui-client/visit';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useActivityNavigation } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Recovery } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { SpaceActivitySheet } from './deferred-space-overlays';
import type { SpaceActivitySheetProps } from './space-activity-sheet';

export type SpaceStoppedScreenViewProps = Pick<
  SpaceActivitySheetProps,
  'items' | 'describe'
> & {
  readonly title: string;
  readonly hostName: string;
  readonly lastGame?: string | null | undefined;
  readonly onBackToSpaces: () => void;
};

function SpaceStoppedActions(props: {
  readonly activityKept: boolean;
  readonly onActivity: () => void;
  readonly onBackToSpaces: () => void;
}): JSX.Element {
  return (
    <>
      <Show when={props.activityKept}>
        <Action
          scope="turn"
          purpose="alternative"
          label={<Trans>See activity</Trans>}
          run={() => props.onActivity()}
          dataSet={{ testid: 'space-stopped-activity' }}
        />
      </Show>
      <Action
        purpose="primary"
        scope="turn"
        label={<Trans>Back to Spaces</Trans>}
        run={() => props.onBackToSpaces()}
        dataSet={{ testid: Handles.spaceStoppedBack }}
      />
    </>
  );
}

/**
 * A space the host stopped: what it was and who hosted it, centred on the
 * page, with the way back to Spaces. When this device kept any of its
 * activity, See activity sits beside the way back, since the top bar's
 * icon alone does not say what it opens.
 */
export function SpaceStoppedScreenView(
  props: SpaceStoppedScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  useActivityNavigation();
  const [activityOpen, setActivityOpen] = createSignal(false);
  const body = (): string => {
    const label = props.title;
    const username = props.hostName;
    return username.length > 0 ? t`${label}, hosted by ${username}` : label;
  };
  return (
    <Section purpose="workspace">
      <ClosedSpace
        name={props.title}
        leave={() => props.onBackToSpaces()}
        onActivity={() => setActivityOpen(true)}
        references={{
          back: Handles.spaceBackToSpaces,
          name: Handles.spaceName,
          stopped: Handles.spaceStopped,
          activity: Handles.spaceActivityButton,
        }}
      >
        <Recovery
          cause="stopped"
          title={t`This space has stopped`}
          body={body()}
          detail={
            <Show when={props.lastGame}>
              {(game) => (
                <Narrative
                  purpose="overview"
                  testId={Handles.spaceStoppedLastGame}
                >
                  <Trans>It stopped while on {game()}</Trans>
                </Narrative>
              )}
            </Show>
          }
        >
          <SpaceStoppedActions
            activityKept={props.items.length > 0}
            onActivity={() => setActivityOpen(true)}
            onBackToSpaces={() => props.onBackToSpaces()}
          />
        </Recovery>
      </ClosedSpace>
      <Show when={activityOpen()}>
        <SpaceActivitySheet
          items={props.items}
          describe={props.describe}
          onClose={() => setActivityOpen(false)}
        />
      </Show>
    </Section>
  );
}
