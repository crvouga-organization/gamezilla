import { preloadInTurn } from '@platform/ui-recovery-client/opening';
import { yieldForPrewarm } from './turn-gap';

export async function evaluateStagesWhenQuiet(
  document: Document,
  name: string,
  evaluate?: (url: string) => Promise<unknown>,
  arrives?: (url: string) => Promise<void>
): Promise<void> {
  const { signal } = new AbortController();
  await yieldForPrewarm(signal);
  for (const stage of preloadInTurn(document, name, arrives)) {
    for (const entry of stage)
      await (evaluate ? evaluate(entry.url) : entry.evaluate());
    await yieldForPrewarm(signal);
  }
}

export function warmStagedModulesOnWall(name: string): Promise<void> {
  return evaluateStagesWhenQuiet(document, `staged:${name}`).catch(
    () => undefined
  );
}
