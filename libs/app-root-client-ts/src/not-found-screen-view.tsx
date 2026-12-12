import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { SearchArt } from '@pkgs/ui-root-client-ts/illustration';
import { ScreenBase } from '@pkgs/ui-root-client-ts/screen-base';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import {
  StateBlock,
  StateBlockActions,
  StateBlockIcon,
} from '@pkgs/ui-root-client-ts/state-block';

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

/**
 * The `*` route: one message, centred in the content area as a single
 * unit. The page title ("Page not found", the screen's one heading) heads
 * it, then the magnifying glass, why it happened without repeating the title, and
 * at most two ways out side by side: Go to Spaces (home), and Go back when
 * there is somewhere to go back to. The header draws no title of its own.
 */
export function NotFoundScreenView(
  props: NotFoundScreenViewProps
): JSX.Element {
  return (
    <ScreenBase
      screenId={props.screenId}
      breadcrumbs={[{ name: props.title }]}
      titlePlacement="content"
      content={() => (
        <StateBlock dataSet={{ testid: Handles.routeNotFound }}>
          <StateBlockIcon icon={SearchArt} />
          <Heading purpose="recovery">{props.title}</Heading>
          <Narrative purpose="overview">
            <Trans>
              The link may be old or mistyped. Your spaces are still here.
            </Trans>
          </Narrative>
          <StateBlockActions>
            <Action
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
          </StateBlockActions>
        </StateBlock>
      )}
    />
  );
}
