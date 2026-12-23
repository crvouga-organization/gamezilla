import { present } from '@pkgs/assert-root-shared-ts/present';
import { browserDetails } from '@pkgs/feedback-client-ts/browser-details';
import { mountBugReports } from '@pkgs/feedback-client-ts/mount-bug-reports';
import { requestBugReport } from '@pkgs/feedback-client-ts/request-bug-report';
import { BugReportStorage } from '@pkgs/feedback-client-ts/storage';
import type { BrowserPort } from '@pkgs/feedback-shared-ts/browser';
import { registerFeedbackContext } from '@pkgs/feedback-shared-ts/context';
import type { DiagnosticProvider } from '@pkgs/feedback-shared-ts/types';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { createFeedbackSubject } from '@pkgs/ui-shell-client-ts/testing/feedback';
import { createExamplePhone } from './example-phone';
import {
  type ConfigureRecords,
  createExampleTeam,
  EXAMPLE_ORIGIN,
} from './example-team';

export type ApplicationCondition =
  | 'working'
  | 'loading'
  | 'crashed'
  | 'cannot-sign-in';

export const EXAMPLE_VERSION = 'example-1.4.0';
export const EXAMPLE_TROUBLE = 'The hint could not be shown';
export const EXAMPLE_ACCOUNT = 'account-alice';
const EXAMPLE_LOCAL_ID = 'local-alice';
const TROUBLE_EVENT = 'example-trouble';
const FAILURES: Partial<Record<ApplicationCondition, string>> = {
  crashed: 'The app crashed while starting',
  'cannot-sign-in': 'Signing in failed',
};

const exampleBrowser: BrowserPort = {
  writeText: () => Promise.resolve(true),
  readText: () => Promise.resolve(null),
  edit: () => true,
  insertText: () => true,
  copyImage: () => Promise.resolve(true),
  saveImage: () => undefined,
  openInNewTab: () => undefined,
  search: () => undefined,
  follow: () => undefined,
  history: () => ({ back: false, forward: false }),
  back: () => undefined,
  forward: () => undefined,
  reload: () => undefined,
  print: () => undefined,
  pageUrl: () => `${EXAMPLE_ORIGIN}/`,
};

function providersOf(
  phone: ReturnType<typeof createExamplePhone>
): DiagnosticProvider[] {
  return [
    ...browserDetails(window, EXAMPLE_VERSION),
    {
      name: 'connection',
      collect: () => ({ online: phone.connection.online() }),
    },
  ];
}

function startApplication(
  subject: ReturnType<typeof createFeedbackSubject>,
  condition: ApplicationCondition
): void {
  const failure = FAILURES[condition];
  const onReport = () => requestBugReport(document);
  if (failure === undefined) {
    subject.start({
      state: condition === 'working' ? 'working' : 'loading',
      onReport,
    });
    return;
  }
  document.dispatchEvent(
    new CustomEvent(TROUBLE_EVENT, { detail: new Error(failure) })
  );
  subject.start({ state: 'failed', message: failure, onReport });
}

type AppParts = {
  readonly team: ReturnType<typeof createExampleTeam>;
  readonly phone: ReturnType<typeof createExamplePhone>;
  readonly device: ObjectStoreImplInMemory;
};

function mountApp(
  session: Session,
  parts: AppParts,
  host: HTMLElement
): ReturnType<typeof mountBugReports> {
  const { clock, timers, createId } = session.ports;
  return mountBugReports({
    window,
    document,
    host,
    endpoint: `${EXAMPLE_ORIGIN}/api/bug-reports`,
    http: parts.team.http,
    store: parts.device,
    clock,
    timers,
    createId,
    screenshot: parts.phone.screenshot,
    compressVideo: parts.phone.compressVideo,
    connection: parts.phone.connection,
    providers: providersOf(parts.phone),
    applicationErrorEvent: TROUBLE_EVENT,
    browser: exampleBrowser,
  });
}

function registerVisitContexts(hasAccount: () => boolean): () => void {
  const forgetVisit = registerFeedbackContext({
    name: 'session',
    collect: () => ({ sessionId: 'example-visit', userId: EXAMPLE_LOCAL_ID }),
  });
  const forgetAccount = registerFeedbackContext({
    name: 'account',
    collect: () => (hasAccount() ? { id: EXAMPLE_ACCOUNT } : {}),
  });
  return () => {
    forgetVisit();
    forgetAccount();
  };
}

type Mounted = ReturnType<typeof mountBugReports>;

function createAppLifecycle(
  session: Session,
  team: ReturnType<typeof createExampleTeam>,
  phone: ReturnType<typeof createExamplePhone>
) {
  let device = new ObjectStoreImplInMemory();
  let condition: ApplicationCondition = 'working';
  let mounted: Mounted | null = null;
  let subject: ReturnType<typeof createFeedbackSubject> | undefined;
  function close(): void {
    mounted?.dispose();
    mounted = null;
    subject?.close();
    subject = undefined;
  }
  async function settle(): Promise<void> {
    await mounted?.ready;
    await session.waitForIdle();
    await mounted?.settled();
    await session.waitForIdle();
  }
  async function boot(next: ApplicationCondition = condition): Promise<void> {
    close();
    condition = next;
    subject = createFeedbackSubject();
    mounted = mountApp(session, { team, phone, device }, subject.host);
    startApplication(subject, condition);
    await settle();
  }
  return {
    boot,
    settle,
    close,
    surface: (): HTMLElement =>
      present(subject?.application, 'the open app surface'),
    draft: () => new BugReportStorage(device, () => '').loadDraft(),
    newDevice(): Promise<void> {
      device = new ObjectStoreImplInMemory();
      return boot();
    },
  };
}

export function createExampleApp(
  session: Session,
  configure?: ConfigureRecords
) {
  const team = createExampleTeam(session.ports.clock, configure);
  const phone = createExamplePhone();
  const lifecycle = createAppLifecycle(session, team, phone);
  let guest = true;
  const forgetContexts = registerVisitContexts(() => !guest);
  return {
    team,
    phone,
    boot: lifecycle.boot,
    settle: lifecycle.settle,
    close(): void {
      lifecycle.close();
      forgetContexts();
    },
    reopen: () => lifecycle.boot(),
    surface: lifecycle.surface,
    draft: lifecycle.draft,
    useAnotherDevice: lifecycle.newDevice,
    setGuest(next: boolean): void {
      guest = next;
    },
    runIntoTrouble(): void {
      document.dispatchEvent(
        new CustomEvent(TROUBLE_EVENT, { detail: new Error(EXAMPLE_TROUBLE) })
      );
    },
  };
}

export type ExampleApp = ReturnType<typeof createExampleApp>;
