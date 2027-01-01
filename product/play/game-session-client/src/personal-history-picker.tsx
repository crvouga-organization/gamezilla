import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { SubscribeQueriesHandle } from '@platform/sync-engine-client/sync-engine-port';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Selection } from '@platform/ui-semantic-client/semantic-selection';
import { createSignal, createUniqueId, onCleanup, Show } from 'solid-js';

export type SpaceHistory = {
  readonly games: readonly { value: string; label: string }[];
  readonly load: (gameId: string) => SubscribeQueriesHandle;
};

type Feedback = { game: string; state: 'loading' | 'failed' | 'empty' };

function returnTo(target: HTMLElement | undefined | null) {
  if (!target) return;
  commitNavigation('within-page', () => undefined, {
    replacement: target,
    restoreTo: target,
  });
  if (target.ownerDocument.activeElement === target)
    target.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
}

function LoadHistory(props: { source: SpaceHistory }) {
  const { t } = useLingui();
  const [feedback, setFeedback] = createSignal<Feedback>();
  const pending = () => feedback()?.state === 'loading';
  const stop = useContinuation({ reveal: true });
  const id = createUniqueId();
  const picker = () =>
    document.querySelector<HTMLElement>(`[data-view-id="${id}"]`);
  let active: SubscribeQueriesHandle | undefined;
  let list: Element | null | undefined;
  function release() {
    const request = active;
    active = undefined;
    request?.unsubscribe();
  }
  onCleanup(() => {
    release();
    // New rows replace the picker. Never follow a response into a new visit.
    queueMicrotask(() => {
      if (list?.isConnected)
        returnTo(
          list.querySelector<HTMLElement>('[data-testid="personal-result"]')
        );
    });
  });
  createSteadyEffect(
    feedback,
    (result) => {
      if (result?.state === 'loading') stop.resume();
      else returnTo(picker());
    },
    { defer: true }
  );
  function choose(id: string) {
    const game = props.source.games.find((option) => option.value === id);
    if (!game || active) return;
    list = picker()?.closest('[data-component="ScreenBodyScrollView"]');
    let request: SubscribeQueriesHandle;
    try {
      request = props.source.load(id);
    } catch {
      setFeedback({ game: game.label, state: 'failed' });
      return;
    }
    active = request;
    setFeedback({ game: game.label, state: 'loading' });
    const finish = (ready: boolean) => {
      if (active !== request) return;
      release();
      setFeedback({ game: game.label, state: ready ? 'empty' : 'failed' });
    };
    void request.ready.then(finish, () => finish(false));
  }
  const message = () => {
    const result = feedback();
    if (!result) return t`Load recent games you played with others in spaces.`;
    if (result.state === 'loading')
      return t`Looking for ${result.game} games in spaces…`;
    if (result.state === 'failed')
      return t`Couldn’t load ${result.game} games. Choose a game to try again.`;
    return t`No recent ${result.game} games were added from spaces.`;
  };
  return (
    <>
      <Narrative
        purpose="metadata"
        update="event"
        meaning={feedback()?.state === 'failed' ? 'failure' : undefined}
      >
        {message()}
      </Narrative>
      <Selection
        purpose="answer"
        accessibleName={t`Game history`}
        labelledByHeading
        placeholder={t`Choose a game`}
        question={t`Choose a game`}
        options={props.source.games}
        inputDataSet={{ 'view-id': id }}
        disabled={pending()}
        value=""
        change={choose}
      />
      <Show when={pending()}>
        <Action
          purpose="support"
          label={t`Stop loading`}
          continuation={stop}
          run={() => {
            release();
            setFeedback(undefined);
          }}
        />
      </Show>
    </>
  );
}

export function EmptyHistory(props: {
  source: SpaceHistory | 'offline' | undefined;
}) {
  return (
    <Section purpose="description">
      <Heading purpose="section">
        <Trans>No finished games on this device</Trans>
      </Heading>
      <Show
        when={props.source !== 'offline' && props.source}
        fallback={
          <Narrative purpose="metadata" update="event">
            {props.source === 'offline' ? (
              <Trans>
                You’re offline. Reconnect to look for games in spaces.
              </Trans>
            ) : (
              <Trans>Games saved on this device will appear here.</Trans>
            )}
          </Narrative>
        }
      >
        {(source) => <LoadHistory source={source()} />}
      </Show>
    </Section>
  );
}
