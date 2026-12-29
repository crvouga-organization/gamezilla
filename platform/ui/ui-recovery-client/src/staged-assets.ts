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
  urls: readonly string[]
): void {
  if (urls.length === 0) return;
  if (
    document.querySelector('base[href]') &&
    new URL(document.baseURI).origin !== new URL(document.URL).origin
  )
    throw new Error('Invalid opening asset origin');
  const existing = new Set(
    [
      ...document.head.querySelectorAll<HTMLLinkElement>(
        'link[rel="modulepreload"],link[rel="preload"][as="style"],link[rel="stylesheet"]'
      ),
    ].map((link) => link.getAttribute('href'))
  );
  for (const url of urls) {
    if (existing.has(url)) continue;
    existing.add(url);
    const link = document.createElement('link');
    if (url.endsWith('.css')) {
      link.rel = 'preload';
      link.as = 'style';
    } else link.rel = 'modulepreload';
    link.crossOrigin = '';
    link.href = url;
    document.head.append(link);
  }
}
