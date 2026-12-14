export function renderAuthorizationReturn(target: URL): string {
  if (target.protocol !== 'https:' && target.protocol !== 'http:')
    throw new Error('Expected a web destination');
  const href = escapeAttribute(target.href);
  return `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>Returning to the app</title></head><body><a href="${href}">Return to the app</a></body></html>`;
}
function escapeAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll("'", '&#39;');
}

type Evidence = (
  | { subject: 'timeline' | 'trouble'; count: number }
  | { subject: 'environment' }
) & { text: string };
function evidenceTitle(data: Evidence) {
  switch (data.subject) {
    case 'timeline':
      return `What led up to it (${data.count} events, oldest first)`;
    case 'trouble':
      return `Trouble the app ran into, in full (${data.count})`;
    case 'environment':
      return 'Device and app';
  }
}
export function issueEvidence(data: Evidence): string[] {
  const heading = evidenceTitle(data);
  return data.subject === 'timeline' && data.count <= 60
    ? [`**${heading}**`, '', data.text, '']
    : [
        `<details><summary>${heading}</summary>`,
        '',
        data.text,
        '',
        '</details>',
        '',
      ];
}
