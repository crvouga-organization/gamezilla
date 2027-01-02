import { DeferredFallback } from '@platform/async-client/deferred-component';
import {
  Arrival,
  useArrivesAgain,
  useStillArriving,
} from '@platform/ui-semantic-client/semantic-arrival';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import {
  AfterOpening,
  type SpaceUpdate,
  SpaceVisit,
} from '@product/space-ui-client/visit';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show, Loading as Suspense } from 'solid-js';
import { SpaceScreenNotice, useSpaceScreenChrome } from './space-screen-chrome';

const COMINGS_AND_GOINGS: ReadonlySet<SpaceUpdate['event']> = new Set<
  SpaceUpdate['event']
>(['arrived', 'left', 'removed']);

function usePeopleChange(
  activity: Accessor<SpaceUpdate | null | undefined>
): Accessor<SpaceUpdate | undefined> {
  return createMemo<SpaceUpdate | undefined>((shown) => {
    const update = activity();
    if (!update) return undefined;
    return COMINGS_AND_GOINGS.has(update.event) ? update : shown;
  });
}

function SpaceWait(): JSX.Element {
  useArrivesAgain();
  return <Loading scope="page" dataSet={{ testid: Handles.spaceLoading }} />;
}

export function useSpaceArrivalHold(waiting: Accessor<boolean>): void {
  useStillArriving(waiting, true);
}

export function SpaceScreenFrame(props: {
  readonly children: JSX.Element;
  /** Not yet known whether the viewer is in the space. */
  readonly arriving?: boolean | undefined;
}): JSX.Element {
  const chrome = useSpaceScreenChrome();
  const change = usePeopleChange(() => chrome.activity);
  return (
    <SpaceVisit
      arriving={props.arriving}
      peopleChange={change()}
      visit={chrome}
      notice={<SpaceScreenNotice />}
    >
      <AfterOpening>
        <DeferredFallback value={null}>
          <Arrival>
            <Suspense fallback={<SpaceWait />}>
              <Show when={chrome.status === 'ready'} fallback={<SpaceWait />}>
                <AfterOpening>{props.children}</AfterOpening>
              </Show>
            </Suspense>
          </Arrival>
        </DeferredFallback>
      </AfterOpening>
    </SpaceVisit>
  );
}
