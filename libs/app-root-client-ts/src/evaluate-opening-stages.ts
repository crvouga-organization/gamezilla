import type { Timers } from '@pkgs/clock-shared-ts/types';

export async function evaluateOpeningStages(
  document: Document,
  timers: Timers,
  evaluate: (url: string) => Promise<unknown>
): Promise<void> {
  const urls =
    document
      .querySelector<HTMLMetaElement>('meta[name="opening-stages"]')
      ?.content.split(' ') ?? [];
  for (const url of urls) {
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.crossOrigin = '';
    link.href = url;
    document.head.append(link);
  }
  for (const url of urls) {
    await evaluate(url);
    await new Promise<void>((resolve) => {
      timers.setTimeout(resolve, 0);
    });
  }
}
