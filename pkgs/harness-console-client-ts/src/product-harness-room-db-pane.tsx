import { useTimers } from '@pkgs/clock-client-ts/solid';
import type { ProductHarnessRoomNode } from '@pkgs/harness-console-shared-ts/ports';
import { Inspection } from '@pkgs/ui-devtools-client-ts/inspector';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Region, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { createLiveReading, subscribeWithPolling } from './live-reading';

const POLL_MS = 500;

export function ProductHarnessRoomDbPane(props: {
  readonly room: ProductHarnessRoomNode;
  readonly subscribe: (listener: () => void) => () => void;
}) {
  const timers = useTimers();
  const snap = createLiveReading(() => {
    const room = props.room;
    return {
      read: () => room.inspect(),
      subscribe: subscribeWithPolling(props.subscribe, timers, POLL_MS),
    };
  });

  return (
    <Show
      when={snap()}
      fallback={
        <Section purpose="unavailable">
          <Empty
            scope="section"
            title="Room gone"
            body="This room topic is no longer live."
          />
        </Section>
      }
    >
      {(current) => (
        <Region purpose="inspection">
          <Details title="Topic" body={current().topic} />
          <Details title={`Roster (${current().roster.length})`}>
            <Show
              when={current().roster.length > 0}
              fallback={<Narrative purpose="annotation">{'Empty'}</Narrative>}
            >
              <Inspection subject="roster" value={current().roster} />
            </Show>
          </Details>
          <Details
            title={`Log (seq ${current().lastSeq}, dedup ${current().dedupSize})`}
          >
            <Show
              when={current().entries.length > 0}
              fallback={
                <Narrative purpose="annotation">{'No events'}</Narrative>
              }
            >
              <Inspection subject="entries" value={current().entries} />
            </Show>
          </Details>
          <Details title="Committed state">
            <Inspection subject="snapshot" value={current().committedState} />
          </Details>
        </Region>
      )}
    </Show>
  );
}

function Details(props: {
  readonly title: string;
  readonly body?: string;
  readonly children?: JSX.Element;
}) {
  return (
    <Section purpose="sequence">
      <Narrative purpose="detail">{props.title}</Narrative>
      <Show when={props.body !== undefined}>
        <Narrative purpose="diagnostic">{props.body}</Narrative>
      </Show>
      {props.children}
    </Section>
  );
}
