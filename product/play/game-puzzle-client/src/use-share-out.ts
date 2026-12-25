import { useClipboard } from '@platform/device-client/solid';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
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

export function useShareOut(): (share: ShareOut) => void {
  const env = useOptionalClientEnv();
  const clipboard = useClipboard();
  const report = useOutcome();
  const shareLink = env?.shareLink;
  const send = ({ path, text }: ShareOut): Promise<void> => {
    if (shareLink)
      return text === undefined
        ? shareLink(path)
        : shareLink(path, { title: text.split('\n')[0] ?? text, text });
    const link = `${shareOrigin(env?.origin())}${path}`;
    return clipboard.writeText(text === undefined ? link : `${text}\n${link}`);
  };
  const attempt = (share: ShareOut, onFailure: () => void): void => {
    void send(share).then(() => {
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
