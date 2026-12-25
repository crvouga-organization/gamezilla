import { sanitize } from '@platform/exploratory-testing-shared/sanitize';

const LONGEST_FENCE = 12;

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

export function code(text: string, limit = 300): string {
  const safe = clip(oneLine(sanitize(text)), limit).replaceAll('`', 'ˋ');
  return safe.length === 0 ? '`(empty)`' : `\`${safe.replaceAll('|', '¦')}\``;
}

export function plain(text: string, limit = 600): string {
  return clip(oneLine(sanitize(text)), limit)
    .replace(/[`<>[\]|*_~]/g, (mark) => `\\${mark}`)
    .replaceAll('@', '@\u200b')
    .replaceAll('#', '#\u200b');
}

export function fenced(text: string, language = 'text', limit = 4_000): string {
  const safe = clip(sanitize(text), limit).replace(/`{3,}/g, (run) =>
    'ˋ'.repeat(Math.min(run.length, LONGEST_FENCE))
  );
  return [`\`\`\`${language}`, safe, '```'].join('\n');
}

export function runText(url: string | null): string {
  return url ?? 'outside GitHub Actions';
}

export function facts(
  rows: readonly (readonly [name: string, value: string])[]
): string {
  return [
    '| | |',
    '| --- | --- |',
    ...rows.map(([name, value]) => `| ${name} | ${value} |`),
  ].join('\n');
}
