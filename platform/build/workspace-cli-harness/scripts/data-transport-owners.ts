import type { DataTransportOwner } from './data-boundaries';

export const DATA_TRANSPORT_PACKAGES: readonly string[] = [
  'platform/sync-engine/sync-engine-client',
];

const WALL =
  'wall that turns the one global fetch into the injected HttpClient';
const AUTH_PORT = 'identity port adapter: sign-in, refresh and session tokens';
const TOOLING =
  'operator tooling that calls a vendor API; never ships to a client';
const TELEMETRY = 'delivers telemetry or diagnostics; carries no feature data';
const ROOM = 'room socket or admission; tick-rate gameplay, not synced rows';
const AUDIO = 'streams audio bytes; authorization stays with the caller';

export const DATA_TRANSPORT_OWNERS: readonly DataTransportOwner[] = [
  {
    path: 'product/games/chess/chess-history-client/src/lichess-download.ts',
    category: 'BINARY_TRANSFER',
    reason:
      'streams a public PGN archive into device storage without creating or syncing account rows',
  },
  {
    path: 'product/billing/billing-shared/src/subscription-offer.ts',
    category: 'PROVIDER_INGRESS',
    reason:
      'names the webhook path the provider calls; the callback route is the only ingress',
  },
  {
    path: 'product/billing/billing-shared/src/sync-billing-offer.ts',
    category: 'PROVIDER_INGRESS',
    reason:
      'operator tooling that publishes the offer to the provider catalog; never ships to a client',
  },
  {
    path: 'platform/system/browser-client/src/sync-post.ts',
    category: 'ENGINE_TRANSPORT',
    reason: 'routes only protocol-tagged sync query and mutation requests',
  },
  {
    path: 'platform/sync-engine/sync-engine-results-shared/src/ask-public-answers.ts',
    category: 'ENGINE_TRANSPORT',
    reason:
      'asks for rows that read the same for everyone, through the fetch it is handed; the engine merges them like any other answer',
  },
  {
    path: 'platform/sync-engine/sync-engine-results-shared/src/read-released-answers.ts',
    category: 'ENGINE_TRANSPORT',
    reason:
      'reads the answers a release carries as files, through the fetch it is handed; the engine merges them like any other answer',
  },
  {
    path: 'platform/system/browser-client/src/sync-post.actor.ts',
    category: 'ENGINE_TRANSPORT',
    reason: 'injects browser fetch into the dedicated sync transport worker',
  },
  {
    path: 'apps/client/src/main.tsx',
    category: 'ENGINE_TRANSPORT',
    reason: WALL,
  },
  {
    path: 'apps/client/src/root.ts',
    category: 'OBSERVABILITY',
    reason: 'startup bug-report endpoint before the app exists',
  },
  {
    path: 'product/feedback/feedback-shared/src/bug-report-path.ts',
    category: 'OBSERVABILITY',
    reason: 'shares the startup bug-report route with the API entry point',
  },
  {
    path: 'apps/stack/src/browser-network-evidence.ts',
    category: 'OBSERVABILITY',
    reason: 'records which /api requests a verified browser made as evidence',
  },
  {
    path: 'apps/stack/src/cross-origin-fetch.ts',
    category: 'CONNECTIVITY_PROBE',
    reason:
      'live-journey device transport that reaches the stack under verification across origins',
  },
  {
    path: 'apps/stack/src/live-browser.ts',
    category: 'CONNECTIVITY_PROBE',
    reason: 'live-journey driver that waits on /api/health of the stack',
  },
  {
    path: 'apps/stack/src/main.tsx',
    category: 'ENGINE_TRANSPORT',
    reason: WALL,
  },
  {
    path: 'apps/stack/src/full-browser-runtime.tsx',
    category: 'ENGINE_TRANSPORT',
    reason: WALL,
  },
  {
    path: 'apps/stack/src/boot.ts',
    category: 'OBSERVABILITY',
    reason: 'startup bug-report endpoint before the app exists',
  },
  {
    path: 'apps/stack/src/worker.ts',
    category: 'PROVIDER_INGRESS',
    reason: 'edge Worker entry that routes /api requests to the API handler',
  },
  {
    path: 'product/app-shell/app-env-client/src/client-env-context.tsx',
    category: 'ENGINE_TRANSPORT',
    reason: 'installs the one HttpClient the engine and every port share',
  },
  {
    path: 'product/app-shell/app-root-client/src/start-browser-observability.ts',
    category: 'OBSERVABILITY',
    reason: 'builds the telemetry endpoint URLs for the browser exporters',
  },
  {
    path: 'product/app-shell/app-root-client/src/wall-read-release.ts',
    category: 'CONNECTIVITY_PROBE',
    reason:
      'reads the static file that names the published release; carries no feature data',
  },
  {
    path: 'product/app-shell/app-root-client/src/refresh-startup-modules.ts',
    category: 'INJECTED_CLIENT',
    reason:
      'reloads the application code modules through the fetch it is handed; carries no feature data',
  },
  {
    path: 'apps/stack/src/rescue.ts',
    category: 'CONNECTIVITY_PROBE',
    reason:
      'reads the published release after a failed start, with no app code to rely on; carries no feature data',
  },
  {
    path: 'apps/stack/src/asset-fallback.ts',
    category: 'INJECTED_CLIENT',
    reason:
      'serves static application assets through the asset binding it is handed; carries no feature data',
  },
  {
    path: 'product/games/chess/chess-study-client/src/wall-opening.ts',
    category: 'BINARY_TRANSFER',
    reason:
      'reads immutable opening reference files shipped with the app from /assets/ without credentials or player data',
  },
  {
    path: 'product/app-shell/app-root-client/src/release-files-url.ts',
    category: 'BINARY_TRANSFER',
    reason:
      'names where recorded voice lines are: beside the page, or the audio route of a local stack',
  },
  {
    path: 'product/app-shell/app-module-shared/src/doorbell.ts',
    category: 'ROOM_BOUNDARY',
    reason:
      'names the socket a guest waits at for visitors; it carries a ring, never rows',
  },
  {
    path: 'product/app-shell/app-root-client/src/offline-client-env.ts',
    category: 'CONNECTIVITY_PROBE',
    reason: 'bounds every request by a deadline while the origin is down',
  },
  {
    path: 'product/app-shell/app-root-client/src/wall-client-env.ts',
    category: 'ENGINE_TRANSPORT',
    reason:
      'composes the origin-aware HttpClient, the health probe and the live-update socket the engine hydrates over',
  },
  {
    path: 'product/app-shell/app-root-shared/src/auth-provider.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'product/app-shell/app-root-shared/src/create-authenticated-fetch.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: 'attaches the session credentials to the shared fetch',
  },
  {
    path: 'product/auth/auth-client/src/auth-bridge.tsx',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'product/auth/auth-client/src/use-identity-refresh.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'product/auth/auth-shared/src/client-request-auth.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: 'builds the credential headers every authenticated request carries',
  },
  {
    path: 'product/auth/auth-shared/src/ensure-anon-auth-fetch.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: 'creates the anonymous identity before any query can run',
  },
  {
    path: 'product/auth/auth-shared/src/refresh-auth-fetch.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: 'refreshes the session token before any query can run',
  },
  {
    path: 'product/auth/auth-shared/src/synthetic-device.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: 'marks a monitor device synthetic at identity bootstrap',
  },
  {
    path: 'product/infrastructure/infra-observability-shared/src/route-groups.ts',
    category: 'OBSERVABILITY',
    reason: 'names the route groups telemetry is aggregated by',
  },
  {
    path: 'platform/observability/observability-transport-client/src/telemetry-share-gate.ts',
    category: 'OBSERVABILITY',
    reason: 'reads the share of pages asked to report from telemetry answers',
  },
  {
    path: 'product/observatory/observatory-client/src/live-report-client.ts',
    category: 'OBSERVABILITY',
    reason: 'reports the live session and asks for the place being watched',
  },
  {
    path: 'product/app-shell/room-app-shared/src/create-room-service.ts',
    category: 'ROOM_BOUNDARY',
    reason: 'forwards a room request to the room Durable Object',
  },
  {
    path: 'product/infrastructure/infra-shared/src/planetscale-backups.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/infrastructure/infra-shared/src/worker-state.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/infrastructure/infra-secrets-shared/src/cf-account-id.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/infrastructure/infra-secrets-shared/src/cf-api-token.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/infrastructure/infra-secrets-shared/src/cli-io.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/infrastructure/infra-secrets-shared/src/feedback-secrets.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/infrastructure/infra-secrets-shared/src/google-oauth-client.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/infrastructure/infra-secrets-shared/src/tts-secrets.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/infrastructure/infra-secrets-shared/src/turbo-token.ts',
    category: 'PROVIDER_INGRESS',
    reason: TOOLING,
  },
  {
    path: 'product/play/game-matchmaking-client/src/use-watched-match.ts',
    category: 'ROOM_BOUNDARY',
    reason:
      'reads unsaved public room positions without granting spectators a player socket',
  },
  {
    path: 'product/spaces/spaces-client/src/space-room-admission.ts',
    category: 'ROOM_BOUNDARY',
    reason: ROOM,
  },
  {
    path: 'product/spaces/spaces-client/src/wall-room-transport.ts',
    category: 'ROOM_BOUNDARY',
    reason: ROOM,
  },
  {
    path: 'product/spaces/spaces-shared/src/space-room-url.ts',
    category: 'ROOM_BOUNDARY',
    reason: ROOM,
  },
  {
    path: 'platform/sign-in/sign-in-inhouse-client/src/auth-client-http.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'platform/sign-in/sign-in-inhouse-client/src/auth-client-linking.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'platform/sign-in/sign-in-inhouse-client/src/auth-client-oauth.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'platform/sign-in/sign-in-inhouse-client/src/create-inhouse-auth-client.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'platform/sign-in/sign-in-inhouse-client/src/email-link-auth-client.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'platform/sign-in/sign-in-inhouse-client/src/in-process-open-auth-session.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'platform/sign-in/sign-in-inhouse-client/src/passkey-requests.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'platform/sign-in/sign-in-inhouse-client/src/sign-out-revocations.ts',
    category: 'AUTH_BOOTSTRAP',
    reason: AUTH_PORT,
  },
  {
    path: 'platform/device/device-capacitor-client/src/wall-capacitor-app-files.ts',
    category: 'ENGINE_TRANSPORT',
    reason:
      'makes the iOS web view answer a read of a shipped file like every other platform',
  },
  {
    path: 'product/feedback/feedback-client/src/debug-recording.ts',
    category: 'OBSERVABILITY',
    reason: 'records the requests a bug report attaches',
  },
  {
    path: 'product/feedback/feedback-client/src/sender.ts',
    category: 'OBSERVABILITY',
    reason: 'sends a bug report',
  },
  {
    path: 'product/feedback/feedback-client/src/wall-browser.ts',
    category: 'OBSERVABILITY',
    reason: WALL,
  },
  {
    path: 'product/feedback/feedback-client/src/wall.ts',
    category: 'OBSERVABILITY',
    reason: WALL,
  },
  {
    path: 'platform/observability/observability-client/src/browser.ts',
    category: 'OBSERVABILITY',
    reason: TELEMETRY,
  },
  {
    path: 'platform/observability/observability-client/src/experience-requests.ts',
    category: 'OBSERVABILITY',
    reason: TELEMETRY,
  },
  {
    path: 'platform/observability/observability-client/src/http-span-exporter.ts',
    category: 'OBSERVABILITY',
    reason: TELEMETRY,
  },
  {
    path: 'platform/tts/tts-client/src/solid.tsx',
    category: 'BINARY_TRANSFER',
    reason: AUDIO,
  },
  {
    path: 'platform/tts/tts-client/src/tts-client.ts',
    category: 'BINARY_TRANSFER',
    reason: AUDIO,
  },
  {
    path: 'platform/ui/ui-recovery-client/src/wall-arriving-files.ts',
    category: 'BINARY_TRANSFER',
    reason:
      'downloads the files of the app itself before the module loader asks for them, because a module that was lost once stays lost',
  },
];
