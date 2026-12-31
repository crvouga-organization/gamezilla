// @io-wall-ok filesystem process
import { readFileSync, writeFileSync } from 'node:fs';
import { arrayOf, isRecord, isString, parseJson } from './json-narrow';

const baseline = 'platform/build/workspace-cli-harness/knip-baseline.json';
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

export function compareKnip(data: unknown, allowed: readonly string[]) {
  const current = knipFindings(data);
  const remaining = new Map<string, number>();
  for (const id of allowed) remaining.set(id, (remaining.get(id) ?? 0) + 1);
  const added = current.filter((id) => {
    const count = remaining.get(id) ?? 0;
    if (!count) return true;
    remaining.set(id, count - 1);
    return false;
  });
  return { current, added };
}

if (import.meta.main) {
  const allowed = parseJson(
    readFileSync(baseline, 'utf8'),
    arrayOf(isString),
    baseline
  );
  const { current, added } = compareKnip(
    JSON.parse(readFileSync(report, 'utf8')),
    allowed
  );
  if (added.length) {
    console.error(added.slice(0, 20).join('\n'));
    console.error(
      `${added.length} new Knip findings. Full report in ${report}`
    );
    process.exitCode = 1;
  } else {
    if (process.argv.includes('--prune'))
      writeFileSync(baseline, JSON.stringify(current, null, 2) + '\n');
    process.stdout.write(
      `Knip: ${current.length} known, ${allowed.length - current.length} removed, 0 new\n`
    );
  }
}
