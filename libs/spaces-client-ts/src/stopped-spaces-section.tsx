import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { SpaceCardData } from '@pkgs/collab-ui-client-ts/space-directory';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SpacesList } from './spaces-list';
import { useStoppedSpacesState } from './use-stopped-spaces';

export function StoppedSpacesView(props: {
  readonly spaces: readonly SpaceCardData[];
  readonly loading?: boolean | undefined;
  readonly onOpenSpace: (spaceId: string) => void;
}): JSX.Element {
  return (
    <Section purpose="directoryPanel" testId={Handles.spacesStopped}>
      <Show
        when={props.loading !== true || props.spaces.length > 0}
        fallback={<Loading scope="directory" />}
      >
        <Show
          when={props.spaces.length > 0}
          fallback={
            <Empty
              scope="directory"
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
          <SpacesList spaces={props.spaces} onOpenSpace={props.onOpenSpace} />
        </Show>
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
