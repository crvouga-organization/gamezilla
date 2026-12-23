import { Handles } from '@product/test-ids-shared/handles';
import { DeferredFallback } from '@platform/async-client/deferred-component';
import { SpaceVisit } from '@platform/space-ui-client/visit';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, Loading as Suspense } from 'solid-js';
import { SpaceScreenNotice, useSpaceScreenChrome } from './space-screen-chrome';

export function SpaceScreenFrame(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const chrome = useSpaceScreenChrome();
  const spinner = createMemo(
    () => <Loading scope="page" dataSet={{ testid: Handles.spaceLoading }} />,
    { lazy: true }
  );
  return (
    <SpaceVisit visit={chrome} notice={<SpaceScreenNotice />}>
      <DeferredFallback value={null}>
        <Suspense fallback={spinner()}>
          <Show when={chrome.status === 'ready'} fallback={spinner()}>
            {props.children}
          </Show>
        </Suspense>
      </DeferredFallback>
    </SpaceVisit>
  );
}
