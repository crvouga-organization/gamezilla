import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import {
  adPrivacyRefresh,
  registerAdPrivacyRefresh,
} from '@libs/app-root-client-ts/ad-privacy';
import { createEffect, createRoot, flush } from 'solid-js';

afterEach(() => {
  registerAdPrivacyRefresh(undefined);
});

test('adPrivacyRefresh tracks inside an effect compute function without untracked read warnings', () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined);
  const refresh = mock(() => undefined);
  try {
    registerAdPrivacyRefresh(refresh);
    const dispose = createRoot((stop) => {
      createEffect(adPrivacyRefresh, (run) => {
        run?.();
      });
      return stop;
    });
    flush();
    dispose();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});
