import { isString } from './checked-shape';
export function isText(text: unknown): text is string {
  return isString(text) && !text.includes('\0');
}

export function plain(text: unknown, limit = 200): string {
  return String(text)
    .replace(/[^\x20-\x7e]+/g, ' ')
    .replace(/#{2,}|:{2,}/g, ' ')
    .replace(/ {2,}/g, ' ')
    .slice(0, limit);
}
