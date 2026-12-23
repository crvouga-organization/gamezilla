import type { ProductHarnessLogBuffer } from '@platform/harness-console-shared/ports';
import { EventHistory } from '@platform/ui-devtools-client/inspector';
import { createLiveReading } from './live-reading';

export function ProductHarnessLogsPane(props: {
  readonly logs: ProductHarnessLogBuffer;
}) {
  const entries = createLiveReading(() => {
    const logs = props.logs;
    return {
      read: () => logs.snapshot(),
      subscribe: (listener) => logs.subscribe(listener),
    };
  });

  return <EventHistory entries={entries()} />;
}
