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
import {
  createSignal,
  createUniqueId,
  onCleanup,
  onSettled,
  Show,
} from 'solid-js';
import { returnToHistory, revealHistoryItem } from './personal-history-focus';

export type SpaceHistory = {
  readonly games: readonly { value: string; label: string }[];
  readonly load: (gameId: string) => SubscribeQueriesHandle;
};

type Feedback = { game: string; state: 'loading' | 'failed' | 'empty' };

function HistoryStatus(props: { result: Feedback | undefined }) {
  const { t } = useLingui();
  const message = () => {
    const result = props.result;
    if (!result) return t`Load recent games you played with others in spaces.`;
    if (result.state === 'loading')
      return t`Looking for ${result.game} games in spaces…`;
    if (result.state === 'failed')
      return t`Couldn’t load ${result.game} games. Choose a game to try again.`;
    return t`No recent ${result.game} games were added from spaces.`;
  };
  return (
    <Narrative
      purpose="metadata"
      update="event"
      meaning={props.result?.state === 'failed' ? 'failure' : undefined}
    >
      {message()}
    </Narrative>
  );
}

function historyControl() {
  const id = createUniqueId();
  const picker = () =>
    document.querySelector<HTMLElement>(`[data-view-id="${id}"]`);
  onSettled(() => {
    const trigger = picker();
    if (!trigger) return;
    const page = trigger.ownerDocument;
    const open = () => {
      if (page.activeElement !== trigger)
        commitNavigation('destination', () => returnToHistory(trigger));
    };
    const follow = () => {
      const option = page.activeElement;
      if (
        option?.matches('[role="option"]') &&
        option.closest('[role="listbox"]')?.id ===
          trigger.getAttribute('aria-controls')
      )
        revealHistoryItem(option);
    };
    trigger.addEventListener('click', open, true);
    page.addEventListener('focusin', follow);
    return () => {
      trigger.removeEventListener('click', open, true);
      page.removeEventListener('focusin', follow);
    };
  });
  return { id, picker };
}

function LoadHistory(props: { source: SpaceHistory }) {
  const { t } = useLingui();
  const [feedback, setFeedback] = createSignal<Feedback>();
  const pending = () => feedback()?.state === 'loading';
  const stop = useContinuation({ reveal: true });
  const { id, picker } = historyControl();
  let active: SubscribeQueriesHandle | undefined;
  let search: HTMLInputElement | null | undefined;
  function release() {
    const request = active;
    active = undefined;
    request?.unsubscribe();
  }
  onCleanup(() => {
    release();
    queueMicrotask(() => {
      if (!search?.isConnected) return;
      const archive = search.closest('[data-screen="personal-games"]');
      returnToHistory(
        archive?.querySelector<HTMLElement>('[data-kind="history-result"]') ??
          search
      );
    });
  });
  createSteadyEffect(
    feedback,
    (result) => {
      if (result?.state === 'loading') stop.resume();
      else returnToHistory(picker());
    },
    { defer: true }
  );
  function choose(value: string) {
    const game = props.source.games.find((option) => option.value === value);
    if (!game || active) return;
    search = picker()
      ?.closest('[data-screen="personal-games"]')
      ?.querySelector<HTMLInputElement>('input[type="search"]');
    let request: SubscribeQueriesHandle;
    try {
      request = props.source.load(value);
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
  return (
    <>
      <HistoryStatus result={feedback()} />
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
