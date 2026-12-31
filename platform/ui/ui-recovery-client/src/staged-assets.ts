export type FileArrives = (url: string) => Promise<void>;

export function stagedAssets(document: Document, name: string): string[][] {
  if (!/^[a-zA-Z0-9:-]+$/.test(name)) throw new Error('Invalid stage name');
  const urls =
    document
      .querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
      ?.content.split(' ')
      .filter(Boolean)
      .map((stage) => stage.split(',')) ?? [];
  if (
    urls
      .flat()
      .some(
        (path) => !/^\/(?:assets\/)?[a-zA-Z0-9_.-]+\.(?:js|css)$/.test(path)
      )
  ) {
    throw new Error('Invalid opening asset path');
  }
  return urls;
}

export function preloadAssets(
  document: Document,
  urls: readonly string[],
  arrives: FileArrives
): void {
  if (urls.length === 0) return;
  if (
    document.querySelector('base[href]') &&
    new URL(document.baseURI).origin !== new URL(document.URL).origin
  )
    throw new Error('Invalid opening asset origin');
  for (const url of urls) void arrives(url);
}
