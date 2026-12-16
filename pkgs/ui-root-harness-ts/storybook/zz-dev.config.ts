import base from './playwright.config';

export default {
  ...base,
  webServer: undefined,
  timeout: 90_000,
  use: { ...base.use, baseURL: 'http://127.0.0.1:6006', trace: 'off', video: 'off' },
  outputDir: '../.cache/zz-dev-results',
};
