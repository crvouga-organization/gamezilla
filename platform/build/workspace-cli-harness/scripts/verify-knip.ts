// @io-wall-ok filesystem process
import { readFileSync } from 'node:fs';
import { isRecord } from './json-narrow';

const report = '.cache/architecture/unused.json';

function keys(issue: unknown) {
  if (!isRecord(issue) || typeof issue['file'] !== 'string')
    throw new Error('Missing Knip file');
  const path = issue['file'].replaceAll('\\', '/');
  const findings = ['files', 'exports', 'types', 'cycles'].flatMap((kind) => {
    const entries: unknown = issue[kind];
    if (!Array.isArray(entries)) throw new Error('Invalid Knip issue ' + kind);
    return entries.map((item: unknown) => {
      if (!isRecord(item) || typeof item['name'] !== 'string')
        throw new Error('Invalid Knip finding ' + path);
      return path + ' ' + kind + (kind === 'files' ? '' : ' ' + item['name']);
    });
  });
  if (!findings.length) throw new Error('Empty Knip issue ' + path);
  return findings;
}

export function knipFindings(data: unknown): string[] {
  if (!isRecord(data) || !Array.isArray(data['issues']))
    throw new Error('Invalid Knip report');
  return data['issues'].flatMap(keys).sort();
}

if (import.meta.main) {
  const findings = knipFindings(JSON.parse(readFileSync(report, 'utf8')));
  if (findings.length) {
    console.error(findings.join('\n'));
    console.error(`${findings.length} Knip findings. Full report in ${report}`);
    process.exitCode = 1;
  } else {
    process.stdout.write('Knip: 0 findings\n');
  }
}
