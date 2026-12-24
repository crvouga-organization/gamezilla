import type { ProductHarness } from '@product/test-world-harness/harness';
import { runScopedCreateId } from '@product/test-world-harness/run-scope';
import type { Lease } from '@product/synthetic-population-server/records';
import { SyntheticPopulationSession } from '@product/synthetic-population-server/synthetic-population-session';

export function maintainFixtureLease(s: ProductHarness, lease: Lease) {
  const timers = s.harness.server.timers;
  const sessions = new SyntheticPopulationSession(
    s.harness.serverSql.sqlClient,
    {
      clock: s.harness.clock,
      createId: runScopedCreateId(s),
      notify: async () => undefined,
    }
  );
  let renewing = false;
  const heartbeat = timers.setInterval(() => {
    if (renewing) return;
    renewing = true;
    void sessions
      .renew(lease)
      .then((renewal) => {
        if (renewal === null) timers.clearInterval(heartbeat);
      })
      .catch(() => timers.clearInterval(heartbeat))
      .finally(() => {
        renewing = false;
      });
  }, 5000);
  const dispose = s.runtime.disposeResources.bind(s.runtime);
  s.runtime.disposeResources = async () => {
    timers.clearInterval(heartbeat);
    await dispose();
  };
}
