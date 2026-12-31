import { useClipboard } from '@platform/device-client/solid';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';

export type ShareOut = {
  readonly path: string;
  readonly text?: string | undefined;
  readonly copied: string;
  readonly notCopied: string;
  readonly notShared: string;
};

function shareOrigin(origin: string | undefined): string {
  return typeof origin === 'string' && origin.startsWith('http') ? origin : '';
}

export function sendShare(
  { path, text }: ShareOut,
  device: {
    origin: () => string | undefined;
    shareLink: ClientEnv['shareLink'];
    writeText: (text: string) => Promise<void>;
  }
): Promise<void> {
  if (device.shareLink)
    return text === undefined
      ? device.shareLink(path)
      : device.shareLink(path, { title: text.split('\n')[0] ?? text, text });
  const link = `${shareOrigin(device.origin())}${path}`;
  return device.writeText(text === undefined ? link : `${text}\n${link}`);
}

export function useShareOut(): (share: ShareOut) => void {
  const env = useOptionalClientEnv();
  const clipboard = useClipboard();
  const report = useOutcome();
  const shareLink = env?.shareLink;
  const attempt = (share: ShareOut, onFailure: () => void): void => {
    void sendShare(share, {
      origin: () => env?.origin(),
      shareLink,
      writeText: (text) => clipboard.writeText(text),
    }).then(() => {
      if (!shareLink) report({ result: 'completed', message: share.copied });
    }, onFailure);
  };
  const failure = (share: ShareOut, retry?: () => void) => (): void => {
    report({
      result: 'failed',
      message: shareLink ? share.notShared : share.notCopied,
      retry,
    });
  };
  return (share) =>
    attempt(
      share,
      failure(share, () => attempt(share, failure(share)))
    );
}
