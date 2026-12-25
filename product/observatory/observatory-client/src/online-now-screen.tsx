import { liveWatchPath } from '@libs/observatory-shared-ts/observatory-routes';
import { DecisionGate } from '@libs/permissions-client-ts/decision-gate';
import { useCan, useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { OnlineNowScreenView } from './online-now-screen-view';
import { useOnlineNow } from './use-online-now';

type OnlineNowRowsProps = {
  readonly search: string;
  readonly canWatch: boolean;
  readonly onSearchChange: (search: string) => void;
  readonly onWatch: (sessionId: string) => void;
};

function OnlineNowRows(props: OnlineNowRowsProps): JSX.Element {
  const list = useOnlineNow();
  return (
    <OnlineNowScreenView
      search={props.search}
      entries={list.entries()}
      loading={list.loading()}
      failed={list.failed()}
      asOfMs={list.asOfMs()}
      canWatch={props.canWatch}
      onSearchChange={props.onSearchChange}
      onWatch={props.onWatch}
      onRetry={list.retry}
    />
  );
}

function OnlineNowContent(): JSX.Element {
  const router = useRouter();
  const watch = useCan(PERMISSION.observatoryWatch);
  const [search, setSearch] = createSignal('');
  const onWatch = (id: string) => router.push(liveWatchPath(id));
  return (
    <OnlineNowRows
      search={search()}
      canWatch={watch()}
      onSearchChange={setSearch}
      onWatch={onWatch}
    />
  );
}

/** `/admin/observatory/online`: wires `OnlineNowScreenView`. */
export function OnlineNowScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.observatoryView);
  return (
    <DecisionGate
      decision={decision()}
      testId="observatory-denied"
      denied={(denial) => (
        <OnlineNowScreenView
          denial={denial}
          search=""
          entries={undefined}
          loading={false}
          failed={false}
          canWatch={false}
          onSearchChange={() => undefined}
          onWatch={() => undefined}
          onRetry={() => undefined}
        />
      )}
    >
      <OnlineNowContent />
    </DecisionGate>
  );
}
