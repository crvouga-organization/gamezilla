import type { Context } from 'hono';

export type WaitUntil = (work: Promise<unknown>) => void;

export function requestWaitUntil(
  c: Pick<Context, 'executionCtx'>
): WaitUntil | undefined {
  try {
    const background = c.executionCtx;
    return (work) => background.waitUntil(work);
  } catch {
    return undefined;
  }
}
