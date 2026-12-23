export function soundSourceKey(source: string): string {
  try {
    const url = new URL(source);
    const asset = /\/((?:platform|product|apps)\/[^/]+\/assets\/.+)$/.exec(
      url.pathname
    );
    return asset?.[1] ?? source;
  } catch {
    return source;
  }
}
