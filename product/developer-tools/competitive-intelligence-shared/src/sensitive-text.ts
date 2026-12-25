type Pattern = { readonly kind: string; readonly pattern: RegExp };

const PATTERNS: readonly Pattern[] = [
  { kind: 'email address', pattern: /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i },
  {
    kind: 'credential in a URL',
    pattern: /[?&#](?:token|key|session|sid|auth|code|password)=[^&\s"]+/i,
  },
  { kind: 'bearer token', pattern: /\bbearer\s+[a-z0-9._-]{16,}/i },
  { kind: 'signed token', pattern: /\beyJ[\w-]{10,}\.[\w-]{10,}\./ },
  {
    kind: 'cookie or session value',
    pattern: /\b(?:set-cookie|sessionid|phpsessid)\s*[:=]\s*\S{8,}/i,
  },
  { kind: 'private key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  {
    kind: 'link to a personal page',
    pattern: /https?:\/\/[^\s"]+\/(?:@|user\/|users\/|member\/|player\/)\w+/i,
  },
  {
    kind: 'phone number',
    pattern: /(?<![\w/.-])\+\d{1,3}[ -]?\d{3}[ -]?\d{3,}/,
  },
];

export function sensitiveKinds(text: string): string[] {
  return PATTERNS.filter(({ pattern }) => pattern.test(text)).map(
    ({ kind }) => kind
  );
}
