import type { ProductHarnessLogBuffer } from '@pkgs/harness-console-shared-ts/ports';
import { EventHistory } from '@pkgs/ui-devtools-client-ts/inspector';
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
