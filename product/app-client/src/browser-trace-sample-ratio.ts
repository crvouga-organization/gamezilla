// @io-wall-ok build
const PRODUCTION_RATIO = 0.01;

export const BROWSER_TRACE_SAMPLE_RATIO: number = import.meta.env.PROD
  ? PRODUCTION_RATIO
  : 1;
