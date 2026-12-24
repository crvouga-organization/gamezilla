import {
  ONLINE_NOW_PATH,
  SYNTHETIC_USERS_PATH,
} from '@product/observatory-shared/observatory-routes';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useCan, useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { useOnlineNowGlance } from './use-online-now';
import { UserObservatoryScreenView } from './user-observatory-screen-view';

function UserObservatoryContent(): JSX.Element {
  const router = useRouter();
  const syntheticUsers = useCan(PERMISSION.syntheticPopulationView);
  const online = useOnlineNowGlance();
  return (
    <UserObservatoryScreenView
      online={online()}
      onOpenOnlineNow={() => router.push(ONLINE_NOW_PATH)}
      canOpenSyntheticUsers={syntheticUsers()}
      onOpenSyntheticUsers={() => router.push(SYNTHETIC_USERS_PATH)}
    />
  );
}

/** `/admin/observatory`: wires `UserObservatoryScreenView`. */
export function UserObservatoryScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.observatoryView);
  return (
    <DecisionGate
      decision={decision()}
      testId="observatory-denied"
      denied={(denial) => (
        <UserObservatoryScreenView
          denial={denial}
          online={{ state: 'loading' }}
          onOpenOnlineNow={() => undefined}
          canOpenSyntheticUsers={false}
          onOpenSyntheticUsers={() => undefined}
        />
      )}
    >
      <UserObservatoryContent />
    </DecisionGate>
  );
}
