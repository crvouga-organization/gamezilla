import { useLingui } from '@platform/lingui-solid-client/macro';
import type { WriteRefusal } from '@platform/sync-engine-client/write-outcome-reads';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { useRefusedChangeCopy } from './refused-change-copy';

/** One refused change: what was not saved, why, and a way to put it away. */
export function RefusedChangeCard(props: {
  readonly refusal: WriteRefusal;
  readonly onDismiss: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const copy = useRefusedChangeCopy();
  const heading = createMemo(() =>
    copy.title(props.refusal.mutationName, props.refusal.code)
  );
  return (
    <Alert
      severity="warning"
      onDismiss={() => props.onDismiss()}
      dismissLabel={t`Dismiss “${heading()}”`}
      dataSet={{
        testid: Handles.refusedChange,
        mutation: props.refusal.mutationName ?? '',
        code: props.refusal.code,
      }}
    >
      <Narrative purpose="citation">{heading()}</Narrative>
      <Narrative purpose="citation">
        {copy.detail(props.refusal.code, props.refusal.meta)}
      </Narrative>
    </Alert>
  );
}
