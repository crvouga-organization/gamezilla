import { Trans } from '@platform/lingui-solid-client/macro';
import { Task } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Empty,
  type EmptyStateAction,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import {
  MultiplayerMenuPlace,
  type MultiplayerPlaceFrame,
} from './multiplayer-place-frame';
import type { SearchSettlement } from './use-search-settlement';

function DeniedWithWayBack(props: {
  readonly denial: DenialView;
  readonly title: string;
  readonly onLeave: () => void;
}): JSX.Element {
  const back = (): EmptyStateAction => ({
    label: <Trans>Back to {props.title}</Trans>,
    onClick: () => props.onLeave(),
  });
  const forward = (): EmptyStateAction | undefined => {
    const action = props.denial.action;
    return action === undefined
      ? undefined
      : { label: action.label, onClick: () => action.onPress() };
  };
  return (
    <Empty
      announce
      scope="page"
      subject={props.denial.subject}
      title={props.denial.title}
      body={
        props.denial.body ?? (
          <Trans>You don’t have access to this space’s matched game.</Trans>
        )
      }
      action={forward() ?? back()}
      secondaryAction={forward() === undefined ? undefined : back()}
      dataSet={props.denial.dataSet}
    />
  );
}

function UnconfirmedSearch(props: {
  readonly title: string;
  readonly retry: () => void;
  readonly onLeave: () => void;
}): JSX.Element {
  return (
    <Empty
      announce
      scope="page"
      subject="matchmaking"
      title={<Trans>Couldn’t confirm cancellation</Trans>}
      body={
        <Trans>
          Check your connection and try again before starting another search.
        </Trans>
      }
      action={{ label: <Trans>Try again</Trans>, onClick: props.retry }}
      secondaryAction={{
        label: <Trans>Back to {props.title}</Trans>,
        onClick: props.onLeave,
      }}
      dataSet={{ testid: 'multiplayer-stop-failed' }}
    />
  );
}

/**
 * Why there is nothing to do here, and what to do about it: the game and
 * the search are still being read, the person may not see them (with the
 * way forward the denial unlocks), or the space's host has no game to
 * watch (with the way back to the game's choices).
 */
export function MultiplayerStatusView(
  props: MultiplayerPlaceFrame & {
    readonly title: string;
    /** Set in the `denied` stage. */
    readonly withdrawal?: SearchSettlement | undefined;
    readonly denial: DenialView | undefined;
    /** Leaves finding an opponent for the game's choices. */
    readonly onLeave: () => void;
  }
): JSX.Element {
  return (
    <MultiplayerMenuPlace
      stage={props.stage}
      clock={props.clock}
      target={props.target}
      notices={props.notices}
      title={props.title}
    >
      <Task>
        <Switch>
          <Match when={props.stage === 'denied' ? props.denial : undefined}>
            {(denial) => (
              <DeniedWithWayBack
                denial={denial()}
                title={props.title}
                onLeave={props.onLeave}
              />
            )}
          </Match>
          <Match when={props.stage === 'unavailable'}>
            <Empty
              announce
              scope="page"
              subject="matchmaking"
              title={<Trans>No game to watch here</Trans>}
              body={
                <Trans>
                  Only friends of the host can watch rated matches. A match can
                  also be private or full.
                </Trans>
              }
              action={{
                label: <Trans>Back to {props.title}</Trans>,
                onClick: () => props.onLeave(),
              }}
              dataSet={{ testid: 'multiplayer-unavailable' }}
            />
          </Match>
          <Match when={props.withdrawal?.retry}>
            {(retry) => (
              <UnconfirmedSearch
                title={props.title}
                retry={retry()}
                onLeave={props.onLeave}
              />
            )}
          </Match>
          <Match when={props.withdrawal?.stopping}>
            <Loading
              scope="page"
              caption={<Trans>Stopping your previous search…</Trans>}
              dataSet={{ testid: 'multiplayer-stopping' }}
            />
          </Match>
          <Match when={props.stage === 'loading'}>
            <Loading
              scope="page"
              caption={<Trans>Loading the game…</Trans>}
              dataSet={{ testid: 'multiplayer-loading' }}
            />
          </Match>
        </Switch>
      </Task>
    </MultiplayerMenuPlace>
  );
}
