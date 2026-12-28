import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { useEventTime } from '@platform/ui-semantic-client/semantic-status';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { useStoppedSpacesState } from './use-stopped-spaces';

function startedAtOf(space: SpaceCardData): string | null {
  const value = space.startedAt?.trim();
  return value !== undefined && value.length > 0 ? value : null;
}

function StoppedSpaceStarted(props: { readonly at: string }): JSX.Element {
  const { t } = useLingui();
  const ago = useEventTime(() => props.at);
  return <>{t`Started ${ago()}`}</>;
}

function StoppedSpaceRow(props: {
  readonly space: SpaceCardData;
  readonly onOpenSpace: (spaceId: string) => void;
}): JSX.Element {
  return (
    <Entry
      behavior="open"
      title={props.space.title}
      value={
        <Show when={startedAtOf(props.space)} keyed>
          {(at) => <StoppedSpaceStarted at={at} />}
        </Show>
      }
      valueKind="timestamp"
      dataSet={{ testid: Handles.spaceLobbyCard(props.space.spaceId) }}
      run={() => props.onOpenSpace(props.space.spaceId)}
    />
  );
}

export function StoppedSpacesView(props: {
  readonly spaces: readonly SpaceCardData[];
  readonly loading?: boolean | undefined;
  readonly onOpenSpace: (spaceId: string) => void;
}): JSX.Element {
  return (
    <Section purpose="directoryPanel" testId={Handles.spacesStopped}>
      <Show
        when={props.spaces.length > 0}
        fallback={
          <Empty
            scope="page"
            announce
            read={{ pending: props.loading === true }}
            subject="archive"
            title={<Trans>No stopped spaces</Trans>}
            body={
              <Trans>
                Spaces you stop stay archived here if you want to review them
                later.
              </Trans>
            }
          />
        }
      >
        <Collection scope="topic">
          <For each={props.spaces} keyed={(space) => space.spaceId}>
            {(space) => (
              <StoppedSpaceRow
                space={space()}
                onOpenSpace={props.onOpenSpace}
              />
            )}
          </For>
        </Collection>
      </Show>
    </Section>
  );
}

export function StoppedSpacesSection(props: {
  readonly onOpenSpace: (spaceId: string) => void;
}): JSX.Element {
  const stopped = useStoppedSpacesState();
  return (
    <StoppedSpacesView
      spaces={stopped.spaces()}
      loading={stopped.isLoading()}
      onOpenSpace={props.onOpenSpace}
    />
  );
}
