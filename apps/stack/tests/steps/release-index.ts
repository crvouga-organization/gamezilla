// @io-wall-ok network
import '@product/app-shell-harness/journeys.steps';
import '@product/app-shell-harness/quoridor-journey.steps';
import './battleship.steps';
import './release-sokoban-recovery';
import './bug-reports.steps';
import './connect-four.steps';
import './matchmaking-health.steps';
import './quoridor.steps';
import { present } from '@platform/assert-shared/present';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { readManifest, STACK_MANIFEST_ENV } from '../../scripts/manifest';
import { useLiveWorld } from './live-world';
import { registerReleaseBillingPages } from './release-billing-pages';

const manifest = readManifest(
  present(process.env[STACK_MANIFEST_ENV], STACK_MANIFEST_ENV)
);

registerReleaseBillingPages(manifest.billingOrigin);
useLiveWorld({
  webOrigin: manifest.webOrigin,
  apiOrigin: manifest.apiOrigin,
  googleAuthorizationOrigin: manifest.idpOrigins.google,
  oauthCallbackOrigin: manifest.apiOrigin,
  http: createGlobalHttpClient(),
});
