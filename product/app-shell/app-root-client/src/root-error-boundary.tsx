import { useClock } from '@platform/clock-client/solid';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { createLogger, type Logger } from '@platform/logger-shared/logger';
import { InteractionHost } from '@platform/ui-semantic-client/semantic-page';
import { i18n } from '@product/app-root-shared/i18n-boot';
import { OpeningContent } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { createMemo, Errored, onSettled } from 'solid-js';
import { markAppBroken } from './app-broken';
import { CrashScreen } from './crash-screen';

type RecoveryProps = {
  readonly copyError: (text: string) => Promise<void>;
  /** The way out of a screen that crashes again on Try again. */
  readonly goToSpaces: (reset: () => void) => void;
};

function announceCrash(error: Error, logger: Logger): void {
  try {
    const event = new CustomEvent('product-crash', {
      detail: error,
    });
    document.dispatchEvent(event);
  } catch (announceFailure: unknown) {
    logger.error('crash could not be announced', {
      error:
        announceFailure instanceof Error
          ? announceFailure.message
          : String(announceFailure),
    });
  }
}

function CrashRecovery(
  props: RecoveryProps & {
    readonly error: unknown;
    readonly reset: () => void;
  }
): JSX.Element {
  const normalized = createMemo(() =>
    props.error instanceof Error ? props.error : new Error(String(props.error))
  );
  const logger = createLogger({
    name: 'root-error-boundary',
    now: useClock().now,
  });
  onSettled(() => {
    announceCrash(normalized(), logger);
    return markAppBroken();
  });
  return (
    <OpeningContent>
      <InteractionHost scope="recovery">
        <CrashScreen
          error={normalized()}
          reset={props.reset}
          goToSpaces={props.goToSpaces}
          copyError={props.copyError}
        />
      </InteractionHost>
    </OpeningContent>
  );
}

export function RootErrorBoundary(
  props: RecoveryProps & { readonly children: JSX.Element }
): JSX.Element {
  return (
    <Errored
      fallback={(error, reset) => (
        <I18nProvider i18n={i18n}>
          <CrashRecovery
            error={error()}
            reset={reset}
            goToSpaces={props.goToSpaces}
            copyError={props.copyError}
          />
        </I18nProvider>
      )}
    >
      {props.children}
    </Errored>
  );
}
