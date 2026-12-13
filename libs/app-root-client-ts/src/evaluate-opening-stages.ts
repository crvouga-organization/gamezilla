import type { Timers } from '@pkgs/clock-shared-ts/types';

export async function evaluateOpeningStages(
  document: Document,
  timers: Timers,
  evaluate: (url: string) => Promise<unknown>,
  name = 'opening-stages'
): Promise<void> {
  const stages =
    document
      .querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
      ?.content.split(' ')
      .filter((stage) => stage !== '')
      .map((stage) => stage.split(',')) ?? [];
  for (const url of stages.flat()) {
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.crossOrigin = '';
    link.href = url;
    document.head.append(link);
  }
  for (const stage of stages) {
    for (const url of stage) await evaluate(url);
    await new Promise<void>((resolve) => {
      timers.setTimeout(resolve, 0);
    });
  }
}
