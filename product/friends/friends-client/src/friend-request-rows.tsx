import { createSteadyEffect } from '@platform/clock-client/steady';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { For, onCleanup, Show } from 'solid-js';
import { REQUESTS_SHOWN, useRequestLimit } from './friend-request-visit';

function firstFriendOrFind(page: Document) {
  const directory = page.querySelector('[data-screen="friends-list"]');
  return (
    directory?.querySelector<HTMLElement>(
      '[role="listitem"] a[href^="/profile/user/"]'
    ) ??
    directory?.querySelector<HTMLElement>(
      `[data-testid="${Handles.friendsEmpty}"] button`
    )
  );
}

function requestHandoff() {
  const active = document.activeElement;
  const list = active?.closest<HTMLElement>(
    '[data-panel-id="friend-requests"]'
  );
  if (!list || !(active instanceof HTMLElement)) return;
  const rows = () => [...list.querySelectorAll('[data-kind="friend-request"]')];
  const index = rows().findIndex((row) => row.contains(active));
  if (index < 0) return;
  return () => {
    if (active.isConnected) return;
    const remaining = list.isConnected ? rows() : [];
    const row = remaining[Math.min(index, remaining.length - 1)];
    const next =
      row instanceof HTMLButtonElement
        ? row
        : (row?.querySelector('a') ?? firstFriendOrFind(list.ownerDocument));
    if (next) {
      commitNavigation('within-page', () => undefined, {
        replacement: list,
        restoreTo: next,
      });
    }
  };
}

export function useRequestAnswer() {
  let resume: (() => void) | undefined;
  onCleanup(() => {
    if (resume) queueMicrotask(resume);
  });
  return async (answer: () => Promise<void>) => {
    resume = requestHandoff();
    try {
      await answer();
    } catch (error) {
      resume = undefined;
      throw error;
    }
  };
}

/** Both directions page independently, with only the visible profiles mounted. */
export function FriendRequestRows(props: {
  readonly ids: readonly string[];
  readonly request: (userId: string) => JSX.Element;
  readonly outgoing?: boolean;
}): JSX.Element {
  const [limit, setLimit] = useRequestLimit(() => props.outgoing === true);
  const visible = () => props.ids.slice(0, limit());
  const remaining = () => props.ids.length - limit();
  let resume: (() => void) | undefined;
  createSteadyEffect(limit, () => {
    resume?.();
    resume = undefined;
  });
  const more = (shown: number) => {
    resume = requestHandoff();
    setLimit(shown + REQUESTS_SHOWN);
  };
  return (
    <>
      <For each={visible()}>{(userId) => props.request(userId)}</For>
      <Show when={remaining() > 0 ? limit() : undefined} keyed>
        {(shown) => (
          <Entry
            behavior="perform"
            title={
              props.outgoing ? (
                <Trans>Show more outgoing requests</Trans>
              ) : (
                <Trans>Show more requests</Trans>
              )
            }
            dataSet={{ kind: 'friend-request' }}
            description={
              <Plural
                value={remaining()}
                one="# more request"
                other="# more requests"
              />
            }
            run={() => more(shown)}
          />
        )}
      </Show>
      <Supplement purpose="announcement">
        <Show when={limit() > REQUESTS_SHOWN}>
          <ShownCount
            count={visible().length}
            outgoing={props.outgoing === true}
          />
        </Show>
      </Supplement>
    </>
  );
}

function ShownCount(props: {
  readonly count: number;
  readonly outgoing: boolean;
}): JSX.Element {
  return (
    <Show
      when={props.outgoing}
      fallback={
        <Plural
          value={props.count}
          one="# request shown"
          other="# requests shown"
        />
      }
    >
      <Plural
        value={props.count}
        one="# outgoing request shown"
        other="# outgoing requests shown"
      />
    </Show>
  );
}
