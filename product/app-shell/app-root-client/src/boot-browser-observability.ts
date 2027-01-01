import { deferredModule } from '@platform/async-shared/deferred';
import { untilItWorks } from '@platform/async-shared/until-it-works';
import { rememberAppUsable } from '@platform/observability-client/experience-launch';
import { setMutationCorrelationIdentity } from '@platform/sync-engine-shared/interaction-correlation';
import {
  installBrowserObsHelper,
  setBrowserSessionId,
} from '@product/app-env-client/browser-identity';
import { installEarlyCrashCapture } from '@product/app-env-client/early-crash-capture';
import {
  getCommitHash,
  hasCommitProvenance,
} from '@product/app-root-shared/app-metadata';
import type { BrowserObservabilityArgs } from './browser-observability-args';
import { lazySingleton } from './lazy-singleton';

const telemetry = deferredModule(() => import('./start-browser-observability'));

const bootClaim = lazySingleton(() => ({ booted: false }));

export function bootBrowserObservability(args: BrowserObservabilityArgs): void {
  const claim = bootClaim();
  if (claim.booted) return;
  claim.booted = true;
  const buildSha = hasCommitProvenance() ? getCommitHash() : 'development';
  const sessionId = args.env.createId();
  setBrowserSessionId(sessionId);
  setMutationCorrelationIdentity(sessionId, buildSha);
  installBrowserObsHelper();
  rememberAppUsable(args.monotonicNow);
  let started = false;
  const startNow = (): void => {
    if (started) return;
    started = true;
    untilItWorks({
      timers: args.env.timers,
      work: telemetry.load,
      done: (loaded) => loaded.startBrowserObservability(args, buildSha),
    });
  };
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    installEarlyCrashCapture({
      targetWindow: window,
      targetDocument: document,
      onEarlyCrash: () => {
        startNow();
        document.dispatchEvent(new Event('app:prefetch-now'));
      },
    });
  }
  args.startWhen(startNow);
}
