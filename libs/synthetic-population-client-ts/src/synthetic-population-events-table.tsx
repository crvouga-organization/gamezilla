import type { SyntheticPopulationEventView } from '@libs/synthetic-population-shared-ts/population-views';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Schema } from '@pkgs/ui-records-client-ts/register';
import {
  type NoResults,
  Register,
  retrieval,
} from '@pkgs/ui-records-client-ts/register';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Diagnostic,
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Prompt, Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { Since, shortId, useInstantLabel } from './synthetic-user-labels';

type EventView = SyntheticPopulationEventView;

export type SyntheticPopulationEventsTableProps = {
  /** The events last read, as recorded; `undefined` before the first read. */
  readonly events: readonly EventView[] | undefined;
  /**
   * Whose events these are: the whole population's name the Synthetic User
   * each belongs to, one Synthetic User's do not repeat it.
   */
  readonly subject: 'population' | 'user';
  /** The read returned as many events as it may: older ones exist unseen. */
  readonly capped?: boolean | undefined;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
  /** Opens the control panel of the Synthetic User an event belongs to. */
  readonly onOpenUser?: ((id: string) => void) | undefined;
};

function EventFacts(props: {
  event: EventView;
  onOpenUser: ((id: string) => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const instant = useInstantLabel();
  const none = () => t`None`;
  return (
    <Collection scope="topic">
      <Entry
        behavior="read"
        title={<Trans>Recorded</Trans>}
        description={<Since at={props.event.created_at} />}
        value={instant(props.event.created_at)}
        valueKind="details"
      />
      <Show
        when={props.onOpenUser !== undefined && props.event.user_id}
        fallback={
          <Entry
            behavior="read"
            title={<Trans>Synthetic User</Trans>}
            description={props.event.user_id ?? none()}
          />
        }
      >
        {(id) => (
          <Entry
            behavior="open"
            title={t`Synthetic User`}
            description={id()}
            run={() => props.onOpenUser?.(id())}
            dataSet={{ testid: 'synthetic-population-event-user' }}
          />
        )}
      </Show>
      <Entry
        behavior="read"
        title={<Trans>Worker</Trans>}
        description={props.event.worker_id ?? none()}
      />
      <Entry
        behavior="read"
        title={<Trans>Version</Trans>}
        description={props.event.application_version ?? t`Unknown`}
      />
      <Entry
        behavior="read"
        title={<Trans>Correlation</Trans>}
        description={props.event.correlation_id}
      />
    </Collection>
  );
}

function EventDetail(props: {
  event: EventView | null;
  onClose: () => void;
  onOpenUser: ((id: string) => void) | undefined;
}): JSX.Element {
  return (
    <Surface
      purpose="details"
      visible={props.event !== null}
      onClose={() => props.onClose()}
      title={props.event?.event}
    >
      <Prompt
        outcome="acknowledge"
        label={<Trans>Close</Trans>}
        leave={props.onClose}
      >
        <Show when={props.event} keyed>
          {(event) => (
            <Section purpose="description">
              <EventFacts event={event} onOpenUser={props.onOpenUser} />
              <Narrative purpose="annotation">
                <Trans>What it recorded</Trans>
              </Narrative>
              <Diagnostic
                context="evidence"
                testId="synthetic-population-event-context"
              >
                {JSON.stringify(event.context, null, 2)}
              </Diagnostic>
            </Section>
          )}
        </Show>
      </Prompt>
    </Surface>
  );
}

function useEventColumns(
  subject: () => 'population' | 'user'
): () => Schema<EventView> {
  const { t } = useLingui();
  const instant = useInstantLabel();
  const reference = (id: string | null) =>
    id === null ? t`None` : <Phrase purpose="identifier">{shortId(id)}</Phrase>;
  return () => [
    {
      key: 'event',
      label: t`Event`,
      meaning: 'identity',
      sortValue: (event) => event.event,
      describe: (event) => (
        <Narrative purpose="record">{event.event}</Narrative>
      ),
    },
    {
      key: 'when',
      label: t`When`,
      meaning: 'moment',
      sortValue: (event) => Date.parse(event.created_at),
      describe: (event) => instant(event.created_at),
    },
    ...(subject() === 'population'
      ? [
          {
            key: 'user',
            label: t`Synthetic User`,
            meaning: 'reference' as const,
            sortValue: (event: EventView) => event.user_id ?? '',
            describe: (event: EventView) => reference(event.user_id),
          },
        ]
      : []),
    {
      key: 'worker',
      label: t`Worker`,
      meaning: 'reference',
      sortValue: (event) => event.worker_id ?? '',
      describe: (event) => reference(event.worker_id),
    },
    {
      key: 'version',
      label: t`Version`,
      meaning: 'reference',
      sortValue: (event) => event.application_version ?? '',
      describe: (event) => event.application_version ?? t`Unknown`,
    },
  ];
}

function EventBrief(props: {
  event: EventView;
  subject: 'population' | 'user';
}): JSX.Element {
  const { t } = useLingui();
  const instant = useInstantLabel();
  const source = () => {
    const user = props.event.user_id;
    const worker = props.event.worker_id;
    if (props.subject === 'population')
      return user === null ? undefined : t`user ${shortId(user)}`;
    return worker === null ? undefined : t`worker ${shortId(worker)}`;
  };
  const origin = () =>
    [instant(props.event.created_at), source()]
      .filter((part) => part !== undefined)
      .join(' · ');
  return (
    <Section purpose="details">
      <Narrative purpose="item">
        <Phrase purpose="name">{props.event.event}</Phrase>
      </Narrative>
      <Narrative purpose="description">{origin()}</Narrative>
    </Section>
  );
}

function useEmptyEvents(): (search: string) => NoResults {
  const { t } = useLingui();
  return (search) => {
    const term = search.trim();
    return term === ''
      ? {
          title: t`No events yet`,
          body: t`Recorded activity appears here as it happens.`,
        }
      : {
          title: t`No events match “${term}”`,
          body: t`Check the event name or id, or clear the search.`,
        };
  };
}

function useEventCount(): (
  shown: number,
  total: number,
  search: string,
  capped: boolean
) => string {
  const { t } = useLingui();
  return (shown, total, search, capped) => {
    const term = search.trim();
    if (term !== '') return t`${shown} of ${total} events match “${term}”`;
    return capped
      ? t`The latest ${total} events; older ones are not shown`
      : plural(total, { one: '# event', other: '# events' });
  };
}

function matches(event: EventView, term: string): boolean {
  return [event.event, event.correlation_id, event.user_id, event.worker_id]
    .join(' ')
    .toLowerCase()
    .includes(term);
}

function useEventsRead(props: SyntheticPopulationEventsTableProps) {
  const { t } = useLingui();
  return () =>
    retrieval({
      pending: props.loading,
      label: t`Reading events…`,
      failure: props.failed
        ? {
            title:
              props.events === undefined
                ? t`Events could not be loaded.`
                : t`Events are not updating.`,
            body:
              props.events === undefined
                ? t`Check your connection and try again.`
                : t`This timeline may be out of date. Check your connection and try again.`,
            onRetry: () => props.onRetry(),
          }
        : undefined,
    });
}

/**
 * Recorded Synthetic Population events, newest first and timed to the
 * second, with a search over their names and ids. The count says how many
 * are shown and whether older ones exist unseen; a row opens what the event
 * recorded and where it came from, read-only. On a phone an event is two
 * lines. Shared by the population's events and one Synthetic User's.
 */
export function SyntheticPopulationEventsTable(
  props: SyntheticPopulationEventsTableProps
): JSX.Element {
  const { t } = useLingui();
  const columns = useEventColumns(() => props.subject);
  const emptyFor = useEmptyEvents();
  const countFor = useEventCount();
  const read = useEventsRead(props);
  const [search, setSearch] = createSignal('');
  const [open, setOpen] = createSignal<EventView | null>(null);
  const rows = () => {
    const term = search().trim().toLowerCase();
    return props.events?.filter((event) => matches(event, term));
  };
  const count = () => {
    const shown = rows();
    return shown === undefined || shown.length === 0
      ? undefined
      : countFor(
          shown.length,
          props.events?.length ?? 0,
          search(),
          props.capped === true
        );
  };
  return (
    <>
      <Register
        label={t`Event timeline`}
        count={count()}
        schema={columns()}
        records={rows()}
        identify={(event) => event.id}
        inspect={(event) => setOpen(event)}
        inspectLabel={(event) => {
          const name = event.event;
          return t`Open ${name}`;
        }}
        order={{ key: 'when', direction: 'descending' }}
        brief={(event) => <EventBrief event={event} subject={props.subject} />}
        search={{
          value: search(),
          onChange: setSearch,
          label: t`Find events`,
          placeholder: t`Event name or id`,
        }}
        read={read()}
        empty={emptyFor(search())}
        testId="synthetic-population-event"
      />
      <EventDetail
        event={open()}
        onClose={() => setOpen(null)}
        onOpenUser={props.onOpenUser}
      />
    </>
  );
}
