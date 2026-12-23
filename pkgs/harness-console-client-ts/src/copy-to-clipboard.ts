// @io-wall-ok platform
function clipboardOf(
  nav: { readonly clipboard?: Clipboard | undefined } | undefined
): Clipboard | undefined {
  return nav?.clipboard;
}

export async function writeClipboard(text: string): Promise<void> {
  const clipboard = clipboardOf(globalThis.navigator);
  if (clipboard === undefined) {
    return;
  }
  await clipboard.writeText(text);
}
