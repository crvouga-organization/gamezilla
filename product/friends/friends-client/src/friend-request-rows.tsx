import { createSteadyEffect } from '@platform/clock-client/steady';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';

const REQUESTS_SHOWN = 4;

/** Keep the same place in this queue when the focused row disappears. */
function requestHandoff() {
  const active = document.activeElement;
  const list = active?.closest<HTMLElement>('[data-panel-id="friend-requests"]');
  if (!list || !(active instanceof HTMLElement)) return;
  const rows = () => [...list.querySelectorAll('[data-kind="friend-request"]')];
  const index = rows().findIndex((row) => row.contains(active));
  if (index < 0) return;
  return () => {
    if (active.isConnected) return;
    const remaining = rows();
    const row = remaining[Math.min(index, remaining.length - 1)];
    const person = row?.querySelector('a');
    if (person) {
      commitNavigation('within-page', () => undefined, {
        replacement: list,
        restoreTo: person,
      });
    }
  };
}

export async function answerRequest(answer: () => Promise<void>): Promise<void> {
  const resume = requestHandoff();
  await answer();
  resume?.();
}

/** Both directions page independently, with only the visible profiles mounted. */
export function FriendRequestRows(props: {
  readonly ids: readonly string[];
  readonly request: (userId: string) => JSX.Element;
  readonly outgoing?: boolean;
}): JSX.Element {
  const [limit, setLimit] = createSignal(REQUESTS_SHOWN);
  const visible = () => props.ids.slice(0, limit());
  const remaining = () => props.ids.length - limit();
  let resume: (() => void) | undefined;
  createSteadyEffect(limit, () => {
    resume?.();
    resume = undefined;
  });
  const more = () => {
    resume = requestHandoff();
    setLimit((count) => count + REQUESTS_SHOWN);
  };
  return (
    <>
      <For each={visible()}>{(userId) => props.request(userId)}</For>
      <Show when={remaining() > 0 && limit()} keyed>
        {() => (
          <Entry
            behavior="perform"
            title={props.outgoing ? <Trans>Show more outgoing requests</Trans> : <Trans>Show more requests</Trans>}
            dataSet={{ kind: 'friend-request' }}
            description={
              <Plural
                value={remaining()}
                one="# more request"
                other="# more requests"
              />
            }
            run={more}
          />
        )}
      </Show>
      <Supplement purpose="announcement">
        <Show when={limit() > REQUESTS_SHOWN}>
          <Plural value={visible().length} one="# request shown" other="# requests shown" />
        </Show>
      </Supplement>
    </>
  );
}
