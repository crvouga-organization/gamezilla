import { escape } from '@pkgs/os-server-ts/tool-form';

function safeReport(text: string) {
  return text
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
      '[redacted]'
    )
    .replace(
      /("(?:[^"]*[_-])?(?:token|password|secret|api[_-]?key|authorization)"\s*:\s*)"(?:\\.|[^"\\])*"/gi,
      '$1"[redacted]"'
    )
    .replace(/((?:bearer|basic)\s+)[^\s"',}]+/gi, '$1[redacted]')
    .replace(/(https?:\/\/)[^/\s]+@/gi, '$1[redacted]@')
    .replace(
      /(bearer\s+|(?:token|password|secret|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
      '$1[redacted]'
    );
}
function structured(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    const rows = text.trim().split('\n');
    if (rows.length > 1 && rows.every((line) => line.startsWith('{'))) {
      try {
        return rows.map((line) => JSON.parse(line));
      } catch {
        return text;
      }
    }
    return text;
  }
}
export function reportPage(text: string, status = 0) {
  const safe = safeReport(text);
  return {
    done: true,
    failed: status !== 0,
    get data() {
      return structured(safe);
    },
    get html() {
      return renderSafe(safe);
    },
  };
}
export function renderReport(text: string) {
  return renderSafe(safeReport(text));
}
function renderSafe(safe: string) {
  if (safe.length <= 250000 && safe.trimStart().startsWith('{')) {
    const summary = summaryTable(safe);
    if (summary) return summary;
  }
  return (
    '<pre>' +
    escape(safe.slice(0, 250000) || 'No records found.') +
    '</pre>' +
    (safe.length > 250000 ? '<p>Showing the first 250,000 characters.</p>' : '')
  );
}
function summaryTable(text: string) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const rows = Object.entries(value).map(([key, item]) => {
    const label = escape(key);
    const formatted = escape(JSON.stringify(item, null, 2));
    const cell =
      item && typeof item === 'object'
        ? '<details><summary>View ' +
          label +
          '</summary><pre>' +
          formatted +
          '</pre></details>'
        : formatted;
    return '<tr><th scope="row">' + label + '</th><td>' + cell + '</td></tr>';
  });
  return (
    '<table><thead><tr><th>Field</th><th>Result</th></tr></thead><tbody>' +
    rows.join('') +
    '</tbody></table>'
  );
}
