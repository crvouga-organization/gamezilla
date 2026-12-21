import { expect, test } from 'bun:test';
import { recordClipboard } from '@pkgs/device-shared-ts/clipboard';

// regression: clipboard-observed-on-wrong-device
test('clipboard observations retain only completed device writes', async () => {
  const pending = Promise.withResolvers<undefined>();
  const recording = recordClipboard({ writeText: () => pending.promise });
  const writing = recording.writeText('puzzle link');
  expect(recording.writes).toEqual([]);
  pending.resolve(undefined);
  await writing;
  expect(recording.last()).toBe('puzzle link');
  const denied = recordClipboard({
    writeText: () => Promise.reject(new Error('denied')),
  });
  await expect(denied.writeText('game record')).rejects.toThrow('denied');
  expect(denied.writes).toEqual([]);
});
