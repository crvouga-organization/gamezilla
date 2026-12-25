import { escape } from './operation';
export function renderSafe(safe: string) {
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
