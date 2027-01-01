export function retainedAssetKey(pathname: string): string | null {
  if (
    !/^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(
      pathname
    ) ||
    pathname.includes('..')
  )
    return null;
  return pathname.slice('/assets/'.length);
}
