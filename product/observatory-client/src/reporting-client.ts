import { defineSubClient } from '@product/sub-client/client';
import { LiveSessionReporter } from './live-session-reporter';

export const LIVE_REPORTING_CLIENT = defineSubClient({
  name: 'observatory',
  routes: [],
  session: LiveSessionReporter,
});
