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

type MultiplayerStatusProps = MultiplayerPlaceFrame & {
  readonly title: string;
  readonly withdrawal?: SearchSettlement | undefined;
  readonly denial: DenialView | undefined;
  readonly onLeave: () => void;
};

function NoMatchToWatch(
  props: Pick<MultiplayerStatusProps, 'title' | 'onLeave'>
): JSX.Element {
  return (
    <Empty
      announce
      scope="page"
      subject="matchmaking"
      title={<Trans>No game to watch here</Trans>}
      body={
        <Trans>
          Only friends of the host can watch rated matches. A match can also be
          private or full.
        </Trans>
      }
      action={{
        label: <Trans>Back to {props.title}</Trans>,
        onClick: () => props.onLeave(),
      }}
      dataSet={{ testid: 'multiplayer-unavailable' }}
    />
  );
}

export function MultiplayerStatusView(
  props: MultiplayerStatusProps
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
            <NoMatchToWatch title={props.title} onLeave={props.onLeave} />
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
