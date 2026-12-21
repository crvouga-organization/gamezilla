// @io-wall-ok platform
export async function writeClipboard(text: string): Promise<void> {
  if (globalThis.navigator?.clipboard === undefined) {
    return;
  }
  await navigator.clipboard.writeText(text);
}
