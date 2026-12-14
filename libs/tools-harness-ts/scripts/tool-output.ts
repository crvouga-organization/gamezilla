import { escape } from '@pkgs/os-server-ts/setup-web';
export function renderReport(text: string) {
  const safe = text
    .replace(/(https?:\/\/)[^/\s]+@/gi, '$1[redacted]@')
    .replace(
      /(bearer\s+|(?:token|password|secret|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
      '$1[redacted]'
    );
  return (
    '<pre>' +
    escape(safe.slice(0, 250000) || 'No records found.') +
    '</pre>' +
    (safe.length > 250000 ? '<p>Showing the first 250,000 characters.</p>' : '')
  );
}
