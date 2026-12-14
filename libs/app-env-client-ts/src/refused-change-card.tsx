import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { WriteRefusal } from '@pkgs/sync-engine-client-ts/write-outcome-reads';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { useRefusedChangeCopy } from './refused-change-copy';

/** One refused change: what was not saved, why, and a way to put it away. */
export function RefusedChangeCard(props: {
  readonly refusal: WriteRefusal;
  readonly onDismiss: () => void;
}): JSX.Element {
  const copy = useRefusedChangeCopy();
  return (
    <Alert
      severity="warning"
      onDismiss={() => props.onDismiss()}
      dataSet={{
        testid: Handles.refusedChange,
        mutation: props.refusal.mutationName ?? '',
        code: props.refusal.code,
      }}
    >
      <Narrative purpose="citation">
        {copy.title(props.refusal.mutationName, props.refusal.code)}
      </Narrative>
      <Narrative purpose="citation">
        {copy.detail(props.refusal.code, props.refusal.meta)}
      </Narrative>
    </Alert>
  );
}
