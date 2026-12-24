export function isSpecFile(path: string): boolean {
  return /\.feature$|^specs\//.test(path);
}
