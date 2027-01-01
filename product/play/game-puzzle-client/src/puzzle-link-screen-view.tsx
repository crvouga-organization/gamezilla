import { Trans } from '@platform/lingui-solid-client/macro';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Empty,
  Failure,
  Loading,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

export type PuzzleLinkStatus =
  | 'opening'
  | 'offline'
  | 'failed'
  | 'unavailable'
  | 'upcoming'
  | 'denied';

export type PuzzleLinkScreenViewProps = {
  readonly status: PuzzleLinkStatus;
  /** Why no space can be opened for the puzzle, for `denied`. */
  readonly denial?: DenialView | undefined;
  /** Open the link again after a connection or loading problem. */
  readonly onRetry: () => void;
  /** Leave for the app's home: the link itself leads nowhere. */
  readonly onGoHome: () => void;
};

function NowhereToGo(props: {
  readonly title: JSX.Element;
  readonly body: JSX.Element;
  readonly onGoHome: () => void;
  readonly testId: string;
}): JSX.Element {
  return (
    <Empty
      scope="page"
      subject="puzzle"
      title={props.title}
      body={props.body}
      action={{ label: <Trans>Go to home</Trans>, onClick: props.onGoHome }}
      dataSet={{ testid: props.testId }}
    />
  );
}

function LinkFailure(
  props: Pick<PuzzleLinkScreenViewProps, 'onRetry' | 'onGoHome'>
): JSX.Element {
  return (
    <Failure
      scope="page"
      cause="failure"
      title={<Trans>This puzzle couldn’t load</Trans>}
      body={<Trans>Try opening the link again.</Trans>}
      retry={{ onClick: props.onRetry }}
      secondary={{
        label: <Trans>Go to home</Trans>,
        onClick: props.onGoHome,
      }}
      dataSet={{ testid: 'puzzle-link-failed' }}
    />
  );
}

/**
 * `/puzzle/[puzzleId]`, presentational: what a puzzle link opens to while
 * it opens, or why it cannot and what to do next.
 * `PuzzleLinkScreen` wires it to the route and the person's space.
 */
export function PuzzleLinkScreenView(
  props: PuzzleLinkScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="document"
      route="puzzle-link"
      trail={[{ name: <Trans>Puzzle</Trans> }]}
      dataSet={{ testid: Handles.puzzleFeedLinkScreen }}
    >
      <Switch
        fallback={
          <Loading scope="page" caption={<Trans>Opening puzzle…</Trans>} />
        }
      >
        <Match when={props.status === 'denied' && props.denial} keyed>
          {(denial) => <Restriction denial={denial} />}
        </Match>
        <Match when={props.status === 'offline'}>
          <Empty
            scope="page"
            subject="offline"
            title={<Trans>Connect to open this puzzle</Trans>}
            body={<Trans>Try this link again when you’re online.</Trans>}
            action={{
              label: <Trans>Try again</Trans>,
              onClick: props.onRetry,
            }}
            dataSet={{ testid: Handles.puzzleFeedOffline }}
          />
        </Match>
        <Match when={props.status === 'failed'}>
          <LinkFailure onRetry={props.onRetry} onGoHome={props.onGoHome} />
        </Match>
        <Match when={props.status === 'upcoming'}>
          <NowhereToGo
            title={<Trans>This daily puzzle isn’t out yet</Trans>}
            body={
              <Trans>Every game gets a new daily puzzle at 00:00 UTC.</Trans>
            }
            onGoHome={props.onGoHome}
            testId="daily-puzzle-upcoming"
          />
        </Match>
        <Match when={props.status === 'unavailable'}>
          <NowhereToGo
            title={<Trans>This puzzle is unavailable</Trans>}
            body={<Trans>Check the link or choose another puzzle.</Trans>}
            onGoHome={props.onGoHome}
            testId={Handles.puzzleFeedLinkUnavailable}
          />
        </Match>
      </Switch>
    </Page>
  );
}
