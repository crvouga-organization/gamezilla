export function plain(text: unknown): string {
  return String(text)
    .replace(/[^\x20-\x7e]+/g, ' ')
    .replace(/#{2,}|:{2,}/g, ' ')
    .replace(/ {2,}/g, ' ')
    .slice(0, 200);
}
