import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { SyntheticUserInspectorScreenView } from './synthetic-user-inspector-screen-view';
import { useSyntheticUser } from './use-synthetic-user';

function InspectorContent(): JSX.Element {
  const params = useLocalSearchParams();
  const user = useSyntheticUser(() => params()['id'] ?? '');
  return (
    <SyntheticUserInspectorScreenView
      user={user.shown()}
      snapshot={user.snapshot()}
      requestedAt={user.shown()?.inspection_requested_at}
      loading={user.loading()}
      failed={user.failed()}
      onRefresh={() => {
        void user.reread();
      }}
      onInspect={() => user.command('inspect')}
    />
  );
}

/** `/admin/observatory/synthetic-users/:id/inspector`: wires `SyntheticUserInspectorScreenView`. */
export function SyntheticUserInspectorScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.syntheticPopulationInspect);
  return (
    <DecisionGate
      decision={decision()}
      testId="synthetic-population-inspect-denied"
      denied={(denial) => (
        <SyntheticUserInspectorScreenView
          denial={denial}
          user={undefined}
          snapshot={null}
          loading={false}
          failed={false}
          onRefresh={() => undefined}
          onInspect={async () => undefined}
        />
      )}
    >
      <InspectorContent />
    </DecisionGate>
  );
}
