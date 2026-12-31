// @io-wall-ok network timers
const ANSWER_LIMIT_MS = 300_000;

export const send = (url: string | URL, init: RequestInit): Promise<Response> =>
  fetch(url, { ...init, signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
