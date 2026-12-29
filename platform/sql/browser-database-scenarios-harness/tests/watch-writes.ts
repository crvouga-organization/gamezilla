import type { StoredFile } from '@platform/browser-model-harness/origin-files';

export function watchWrites(
  files: readonly StoredFile[],
  written: () => void
): Disposable {
  const state = { isWatching: true };
  const tell = (): void => {
    if (state.isWatching) written();
  };
  const telling = (bytes: Uint8Array): Uint8Array =>
    Object.assign(bytes, {
      set: (from: ArrayLike<number>, at?: number) => {
        Uint8Array.prototype.set.call(bytes, from, at);
        tell();
      },
      fill: (value: number, from?: number, to?: number) => {
        Uint8Array.prototype.fill.call(bytes, value, from, to);
        tell();
        return bytes;
      },
    });
  for (const file of files) {
    let bytes = telling(file.bytes);
    Object.defineProperty(file, 'bytes', {
      get: () => bytes,
      set: (next: Uint8Array) => {
        bytes = telling(next);
      },
    });
  }
  return {
    [Symbol.dispose]: () => {
      state.isWatching = false;
    },
  };
}
