import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';

import {
  Empty,
  type EmptyStateAction,
  Failure,
  Loading,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';

export type MultiplayerLinkStatus =
  | 'opening'
  | 'limited'
  | 'failed'
  | 'unavailable';

export type MultiplayerLinkScreenViewProps = {
  readonly status: MultiplayerLinkStatus;
  /** Why the person cannot open another space, while `limited`. */
  readonly denial?: DenialView | undefined;
  readonly onRetry: () => void;
  readonly onGoToSpaces: () => void;
};

function SpaceLimitWithWayToSpaces(props: {
  readonly denial: DenialView;
  readonly onGoToSpaces: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const spaces = (): EmptyStateAction => ({
    label: t`Go to Spaces`,
    onClick: () => props.onGoToSpaces(),
  });
  const forward = (): EmptyStateAction | undefined => {
    const action = props.denial.action;
    return action === undefined
      ? undefined
      : { label: action.label, onClick: () => action.onPress() };
  };
  return (
    <Empty
      scope="page"
      subject={props.denial.subject}
      title={props.denial.title}
      body={props.denial.body}
      action={forward() ?? spaces()}
      secondaryAction={forward() === undefined ? undefined : spaces()}
      dataSet={props.denial.dataSet}
    />
  );
}

function Opening(props: {
  readonly match: MultiplayerLinkScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Page
      purpose="document"
      route="multiplayer-link"
      onRefresh={() => props.match.onRetry()}
      trail={[{ name: <Trans>Multiplayer</Trans> }]}
      dataSet={{ testid: 'multiplayer-link-screen' }}
    >
      <Switch
        fallback={
          <Loading
            scope="page"
            caption={<Trans>Opening your space…</Trans>}
            dataSet={{ testid: 'multiplayer-link-opening' }}
          />
        }
      >
        <Match
          when={
            props.match.status === 'limited' ? props.match.denial : undefined
          }
        >
          {(denial) => (
            <SpaceLimitWithWayToSpaces
              denial={denial()}
              onGoToSpaces={props.match.onGoToSpaces}
            />
          )}
        </Match>
        <Match when={props.match.status === 'failed'}>
          <Failure
            scope="page"
            title={t`Couldn’t open multiplayer`}
            body={t`Your space didn’t open this time. Nothing you had is lost. Try again, or go to Spaces.`}
            retry={{
              label: t`Try again`,
              onClick: () => props.match.onRetry(),
              dataSet: { testid: 'multiplayer-link-retry' },
            }}
            secondary={{
              label: t`Go to Spaces`,
              onClick: () => props.match.onGoToSpaces(),
            }}
            dataSet={{ testid: 'multiplayer-link-failed' }}
          />
        </Match>
      </Switch>
    </Page>
  );
}

/**
 * What a game's multiplayer link opens to, presentational: going to the
 * person's own space, why they cannot open another, a way to try again or
 * go to Spaces when opening failed, or an out-of-date link.
 */
export function MultiplayerLinkScreenView(
  props: MultiplayerLinkScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.status === 'unavailable'}
      fallback={<Opening match={props} />}
    >
      <Page
        purpose="document"
        route="multiplayer-link-unavailable"
        trail={[{ name: <Trans>Multiplayer</Trans> }]}
      >
        <Failure
          scope="page"
          title={<Trans>This game can’t be played online</Trans>}
          body={
            <Trans>
              The link may be out of date. Open Spaces and pick a game there.
            </Trans>
          }
          secondary={{
            label: <Trans>Go to Spaces</Trans>,
            onClick: () => props.onGoToSpaces(),
          }}
        />
      </Page>
    </Show>
  );
}
