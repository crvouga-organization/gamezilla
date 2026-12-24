export function isSpecFile(path: string): boolean {
  return /\.feature$|^(?:(?:product|platform)\/[^/]+\/|product\/games\/[^/]+\/)?specs\//.test(
    path
  );
}
