import { serveActorWorker } from '@platform/browser-client/actor-transport';
import entry from '@platform/observability-transport-client/telemetry-batch.actor';

serveActorWorker(async () => entry);
