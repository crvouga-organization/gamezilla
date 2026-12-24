const HOME = /(?:\/home|\/Users)\/[^/\s:'"]+/g;
const CREDENTIALS: readonly RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bsk[-_](?:live|test|ant|proj)[-_A-Za-z0-9]{12,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:bearer|basic)\s+[A-Za-z0-9+/_=.-]{16,}/gi,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/gi,
];
const EMAIL = /\b[A-Za-z0-9._%+-]+@(?<host>[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const SYNTHETIC_HOST =
  /(?:^|\.)(?:example(?:\.(?:com|org|net))?|test|invalid|localhost)$/i;

export function hasCredential(text: string): boolean {
  return CREDENTIALS.some((pattern) => text.search(pattern) >= 0);
}

export function sanitize(text: string): string {
  let safe = text.replace(HOME, '~');
  for (const pattern of CREDENTIALS) safe = safe.replace(pattern, '[redacted]');
  return safe.replace(EMAIL, (address, host: string) =>
    SYNTHETIC_HOST.test(host) ? address : '[email]'
  );
}
