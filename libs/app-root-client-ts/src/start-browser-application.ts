import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import { reportLaunch } from '@pkgs/ui-recovery-client-ts/opening';

export type BrowserApplicationStarter = {
  readonly load: () => Promise<unknown>;
  readonly refreshAssets: () => Promise<void>;
  readonly recoveryAttempted: () => boolean;
  readonly markRecoveryAttempted: () => void;
  readonly clearRecoveryAttempted: () => void;
  readonly reload: () => void;
  readonly showFailure: (error: unknown) => void;
};

export async function startBrowserApplication(
  starter: BrowserApplicationStarter
): Promise<void> {
  try {
    await starter.load();
    starter.clearRecoveryAttempted();
  } catch (error) {
    if (!starter.recoveryAttempted()) {
      starter.markRecoveryAttempted();
      await starter.refreshAssets();
      starter.reload();
      return;
    }
    starter.showFailure(error);
    throw error;
  }
}

export function startupFailureReference(
  build: string,
  createId: () => string
): string {
  const release = build.length > 0 ? build.slice(0, 7) : 'unknown';
  return `${release}-${createId().replaceAll('-', '').slice(0, 8)}`;
}

type StartupFailureArgs = {
  readonly document: Document;
  readonly reload: () => void;
  readonly development: boolean;
  readonly reference: string;
  readonly error?: unknown;
};

export function showBrowserStartupFailure(args: StartupFailureArgs): void {
  args.document.dispatchEvent(
    new CustomEvent('product-crash', {
      detail: `App startup failed. Reference: ${args.reference}`,
    })
  );
  reportLaunch({ state: 'failed', product: PRODUCT_NAME, ...args });
}
