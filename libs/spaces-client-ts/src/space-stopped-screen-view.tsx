import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { ClosedSpace } from '@pkgs/space-ui-client-ts/visit';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { useActivityNavigation } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Recovery } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import {
  SpaceActivitySheet,
  type SpaceActivitySheetProps,
} from './space-activity-sheet';

export type SpaceStoppedScreenViewProps = Pick<
  SpaceActivitySheetProps,
  'items' | 'describe'
> & {
  readonly title: string;
  readonly hostName: string;
  readonly lastGame?: string | null | undefined;
  readonly onBackToSpaces: () => void;
};

/** Identify the space that closed, review its activity and return to Spaces. */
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
          <Action
            scope="choice"
            label={<Trans>Back to Spaces</Trans>}
            run={() => props.onBackToSpaces()}
            dataSet={{ testid: Handles.spaceStoppedBack }}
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
