import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Recovery } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

export type SpaceUnreachableScreenViewProps = {
  /** Custom title, or the localized "<host>'s space" fallback. */
  readonly title: string;
  /** Waits for the space afresh. */
  readonly onRetry: () => void;
  readonly onBackToSpaces: () => void;
};

/**
 * `/space/:id` when the space has not answered for a while with a
 * connection, presentational: word of that, Try again, and the way back to
 * Spaces, so nobody waits on a space without end.
 */
export function SpaceUnreachableScreenView(
  props: SpaceUnreachableScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Page
      purpose="unavailable"
      route="space-unreachable"
      onRefresh={() => props.onRetry()}
      trail={[
        { name: <Trans>Spaces</Trans>, href: '/' },
        { name: t`Can't reach this space right now` },
      ]}
    >
      <Recovery
        cause="unreachable"
        title={t`Can't reach this space right now`}
        body={t`${props.title} didn't answer. Check your connection, then try again.`}
        testId={Handles.spaceUnreachable}
      >
        <Action
          purpose="primary"
          scope="turn"
          cue="retry"
          label={<Trans>Try again</Trans>}
          run={() => props.onRetry()}
          dataSet={{ testid: Handles.spaceUnreachableRetry }}
        />
        <Action
          scope="turn"
          purpose="alternative"
          cue="back"
          label={<Trans>Back to Spaces</Trans>}
          run={() => props.onBackToSpaces()}
          dataSet={{ testid: Handles.spaceUnreachableBack }}
        />
      </Recovery>
    </Page>
  );
}
