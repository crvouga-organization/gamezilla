import { isResizeNotice } from '@platform/browser-client/resize-notice';

export type BufferedCrash = {
  readonly error: unknown;
  readonly source: string;
};

type EventSourcePort = Pick<
  EventTarget,
  'addEventListener' | 'removeEventListener'
>;

const MAX_EARLY_CRASHES = 25;

const captureState: {
  earlyCrashSeen: boolean;
  readonly earlyCrashes: BufferedCrash[];
  earlyWakeup: (() => void) | undefined;
  removeEarlyCapture: (() => void) | undefined;
} = {
  earlyCrashSeen: false,
  earlyCrashes: [],
  earlyWakeup: undefined,
  removeEarlyCapture: undefined,
};

export function hasEarlyCrash(): boolean {
  return captureState.earlyCrashSeen;
}

export function bufferEarlyCrash(error: unknown, source: string): void {
  captureState.earlyCrashSeen = true;
  if (captureState.earlyCrashes.length < MAX_EARLY_CRASHES) {
    captureState.earlyCrashes.push({ error, source });
  }
  const wake = captureState.earlyWakeup;
  captureState.earlyWakeup = undefined;
  wake?.();
}

export function drainEarlyCrashes(): readonly BufferedCrash[] {
  captureState.removeEarlyCapture?.();
  captureState.earlyWakeup = undefined;
  return captureState.earlyCrashes.splice(0);
}

export function installEarlyCrashCapture(args: {
  readonly targetWindow: EventSourcePort;
  readonly targetDocument: EventSourcePort;
  readonly onEarlyCrash?: () => void;
}): () => void {
  captureState.removeEarlyCapture?.();
  captureState.earlyWakeup = args.onEarlyCrash;
  const onError = (event: Event) => {
    if (isResizeNotice(event)) return;
    const message =
      'message' in event && typeof event.message === 'string'
        ? event.message
        : undefined;
    const error: unknown =
      'error' in event ? Reflect.get(event, 'error') : message;
    bufferEarlyCrash(error ?? message, 'window.onerror.early');
  };
  const onUnhandledRejection = (event: Event) => {
    const reason: unknown =
      'reason' in event ? Reflect.get(event, 'reason') : event;
    bufferEarlyCrash(reason, 'window.unhandledrejection.early');
  };
  const onPreloadError = (event: Event) => {
    const payload: unknown =
      'payload' in event ? Reflect.get(event, 'payload') : 'vite:preloadError';
    bufferEarlyCrash(payload, 'vite:preloadError.early');
  };
  const onProductCrash = (event: Event) => {
    const detail: unknown =
      event instanceof CustomEvent ? event.detail : 'product-crash';
    bufferEarlyCrash(detail, 'product-crash.early');
  };
  args.targetWindow.addEventListener('error', onError);
  args.targetWindow.addEventListener(
    'unhandledrejection',
    onUnhandledRejection
  );
  args.targetWindow.addEventListener('vite:preloadError', onPreloadError);
  args.targetDocument.addEventListener('product-crash', onProductCrash);
  const remove = (): void => {
    args.targetWindow.removeEventListener('error', onError);
    args.targetWindow.removeEventListener(
      'unhandledrejection',
      onUnhandledRejection
    );
    args.targetWindow.removeEventListener('vite:preloadError', onPreloadError);
    args.targetDocument.removeEventListener('product-crash', onProductCrash);
    captureState.removeEarlyCapture = undefined;
  };
  captureState.removeEarlyCapture = remove;
  return remove;
}
