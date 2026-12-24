import type { HarnessSlice } from '@product/test-world-harness/slices';
import { LIVE_REPORTING_CLIENT } from '@product/observatory-client/reporting-client';
import { OBSERVATORY_CLIENT } from '@product/observatory-client/sub-client';
import { createObservatoryServer } from '@product/observatory-server/observatory-server';
import { createLiveReportingServer } from '@product/observatory-server/sub-server';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';
import { syntheticPopulationForObservatory } from '@product/synthetic-population-server/observatory-port';

export const OBSERVATORY_HARNESS_SLICE: HarnessSlice = {
  name: 'observatory',
  sub: OBSERVATORY_SUB,
  client: { ...LIVE_REPORTING_CLIENT, ...OBSERVATORY_CLIENT },
  server: () => ({
    ...createObservatoryServer(syntheticPopulationForObservatory),
    subs: [createLiveReportingServer(syntheticPopulationForObservatory)],
  }),
};
