import { useLingui } from '@platform/lingui-solid-client/macro';
import { Alerts, Failure } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

type PackPlayFailureProps = {
  failure: string | null;
  onRetry: () => void;
};

export function PackPlayFailureNotice(
  props: PackPlayFailureProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.failure}>
      <Failure
        scope="section"
        title={t`The puzzle was not started`}
        body={props.failure ?? ''}
        retry={{ onClick: () => props.onRetry() }}
        dataSet={{ testid: 'content-play-failed' }}
      />
    </Show>
  );
}

export function PackPlayFailure(props: PackPlayFailureProps): JSX.Element {
  return (
    <Alerts scope="page" lifetime="event">
      <PackPlayFailureNotice failure={props.failure} onRetry={props.onRetry} />
    </Alerts>
  );
}
