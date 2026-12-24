import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { replaySyntheticUser } from '@product/synthetic-population-shared/population-operations';
import { useMutationOutcome } from '@platform/sync-engine-client/create-query';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { SyntheticUserReplayScreenView } from './synthetic-user-replay-screen-view';
import { usePopulationOperations } from './use-population-operations';
import { useSyntheticUser } from './use-synthetic-user';

function ReplayContent(): JSX.Element {
  const params = useLocalSearchParams();
  const id = () => params()['id'] ?? '';
  const operations = usePopulationOperations();
  const user = useSyntheticUser(id);
  const latest = useMutationOutcome(replaySyntheticUser);
  const result = createMemo(() => {
    const outcome = latest();
    return outcome?.phase === 'succeeded' && outcome.result.userId === id()
      ? outcome.result
      : null;
  });
  return (
    <SyntheticUserReplayScreenView
      user={user.shown()}
      result={result()}
      onReplay={() => operations.replay(id())}
    />
  );
}

/** `/admin/observatory/synthetic-users/:id/replay`: wires `SyntheticUserReplayScreenView`, gated on replay. */
export function SyntheticUserReplayScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.syntheticPopulationReplay);
  return (
    <DecisionGate
      decision={decision()}
      testId="synthetic-population-replay-denied"
      denied={(denial) => (
        <SyntheticUserReplayScreenView
          denial={denial}
          user={undefined}
          result={null}
          onReplay={async () => undefined}
        />
      )}
    >
      <ReplayContent />
    </DecisionGate>
  );
}
