import type { SyntheticPopulationEventView } from '@libs/synthetic-population-shared-ts/population-views';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Schema } from '@pkgs/ui-records-client-ts/register';
import {
  type NoResults,
  Register,
  retrieval,
} from '@pkgs/ui-records-client-ts/register';
import {
  Diagnostic,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Prompt, Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { useMomentLabel } from './synthetic-user-labels';

export type SyntheticPopulationEventsTableProps = {
  /** The events last read, as recorded; `undefined` before the first read. */
  readonly events: readonly SyntheticPopulationEventView[] | undefined;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
};

function EventDetail(props: {
  event: SyntheticPopulationEventView | null;
  onClose: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const moment = useMomentLabel();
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
          {(event) => {
            const correlation = event.correlation_id;
            const at = moment(event.created_at);
            return (
              <Section purpose="description">
                <Narrative purpose="annotation">{t`Recorded ${at}`}</Narrative>
                <Narrative purpose="annotation">{t`Correlation ${correlation}`}</Narrative>
                <Diagnostic
                  context="evidence"
                  testId="synthetic-population-event-context"
                >
                  {JSON.stringify(event.context, null, 2)}
                </Diagnostic>
              </Section>
            );
          }}
        </Show>
      </Prompt>
    </Surface>
  );
}

function useEventColumns(): () => Schema<SyntheticPopulationEventView> {
  const { t } = useLingui();
  const moment = useMomentLabel();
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
      describe: (event) => moment(event.created_at),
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

function useEmptyEvents(): (search: string) => NoResults {
  const { t } = useLingui();
  return (search) =>
    search.trim() === ''
      ? {
          title: t`No events yet`,
          body: t`Recorded activity appears here as it happens.`,
        }
      : {
          title: t`No events match that search`,
          body: t`Check the event name or correlation, or clear the search.`,
        };
}

/**
 * Recorded Synthetic Population events as a table, newest first, with a
 * search over their names; a row opens its correlation and context
 * read-only. Shared by the population's events and one Synthetic User's.
 */
export function SyntheticPopulationEventsTable(
  props: SyntheticPopulationEventsTableProps
): JSX.Element {
  const { t } = useLingui();
  const columns = useEventColumns();
  const emptyFor = useEmptyEvents();
  const [search, setSearch] = createSignal('');
  const [open, setOpen] = createSignal<SyntheticPopulationEventView | null>(
    null
  );
  const rows = () => {
    const term = search().trim().toLowerCase();
    return props.events?.filter((event) =>
      `${event.event} ${event.correlation_id}`.toLowerCase().includes(term)
    );
  };
  const count = () => {
    const total = String(rows()?.length ?? 0);
    return rows() === undefined ? undefined : t`${total} events`;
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
        search={{
          value: search(),
          onChange: setSearch,
          label: t`Find events`,
          placeholder: t`Event name or correlation`,
        }}
        read={retrieval({
          pending: props.loading,
          label: t`Reading events…`,
          failure: props.failed
            ? {
                title: t`Events could not be loaded.`,
                body: t`Check your connection and try again.`,
                onRetry: () => props.onRetry(),
              }
            : undefined,
        })}
        empty={emptyFor(search())}
        testId="synthetic-population-event"
      />
      <EventDetail event={open()} onClose={() => setOpen(null)} />
    </>
  );
}
