import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Recovery } from '@platform/ui-semantic-client/semantic-state';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type NotFoundScreenViewProps = {
  /** Stable DOM `data-screen` id. */
  readonly screenId: string;
  /** The page title, the screen's one heading. */
  readonly title: JSX.Element;
  /** Spaces, the app's home: the primary way out. */
  readonly onGoToSpaces: () => void;
  /** Return where the person was; only when the app has a screen to return to. */
  readonly onGoBack?: (() => void) | undefined;
};

/** Returns to Spaces or the preceding destination when a link no longer resolves. */
export function NotFoundScreenView(
  props: NotFoundScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="missing"
      route={props.screenId}
      trail={[{ name: props.title }]}
    >
      <Recovery
        cause="unknown-route"
        testId={Handles.routeNotFound}
        title={props.title}
        body={
          <Trans>
            The link may be old or mistyped. Your spaces are still here.
          </Trans>
        }
      >
        <Action
          purpose="primary"
          label={<Trans>Go to Spaces</Trans>}
          run={() => props.onGoToSpaces()}
          dataSet={{ testid: Handles.routeNotFoundAction }}
        />
        <Show when={props.onGoBack}>
          {(goBack) => (
            <Action
              purpose="alternative"
              label={<Trans>Go back</Trans>}
              run={() => goBack()()}
            />
          )}
        </Show>
      </Recovery>
    </Page>
  );
}
