import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatter } from '@lingui/format-po';
import { machineDraft as ar } from '@product/app-root-shared/language-catalogue-ar';
import { machineDraft as pl } from '@product/app-root-shared/language-catalogue-pl';

const filename = resolve(import.meta.dir, '../locales/en/messages.po');
export const drafts: Record<string, Record<string, string>> = { pl, ar };
export const english = await formatter().parse(readFileSync(filename, 'utf8'), {
  locale: 'en',
  sourceLocale: 'en',
  filename,
});

const source = /^(.*?-client)\/src\/.*(?<!\.stories|\.example)\.tsx?$/;
const packages = new Map<string, Set<string>>();
const frame = [
  'iH8pgl',
  'yz7wBu',
  'DPfwMq',
  'c3XJ18',
  '2FYpfJ',
  'h5uCu8',
  'hlkT6N',
  'iu7tUI',
];
export const converted = new Set(frame);
const flow =
  /\/(?:settings-screen-view|language-setting|work-offline-status|connection-copy|connection-screen-view|diagnostics-section|preferences|sound-controls|preference-switches|pull-to-refresh\/index|theme-controls\/index|push-settings-section|push-switch-row)\.tsx$/;

for (const [id, entry] of Object.entries(english)) {
  for (const [path] of entry.origin ?? []) {
    const owner = source.exec(path)?.[1];
    if (!owner) continue;
    const ids = packages.get(owner) ?? new Set();
    ids.add(id);
    packages.set(owner, ids);
    if (flow.test(path)) converted.add(id);
  }
}

if (import.meta.main && process.argv.includes('--messages')) {
  const ids = new Set([...converted, ...Object.keys(pl), ...Object.keys(ar)]);
  const rows = [...ids]
    .sort()
    .map((id) =>
      [
        id,
        english[id]?.message ?? english[id]?.translation,
        drafts['pl']?.[id],
        drafts['ar']?.[id],
      ].join('\t')
    );
  process.stdout.write(rows.join('\n') + '\n');
} else if (import.meta.main) {
  const lines = [
    'Package · extracted English IDs · available translations (including reused IDs)',
  ];
  for (const [owner, ids] of [...packages].sort()) {
    const counts = Object.entries(drafts).map(([language, messages]) => {
      const total = [...ids].filter((id) => messages[id]).length;
      return `${language} ${total}/${ids.size} (${((100 * total) / ids.size).toFixed(1)}%)`;
    });
    lines.push([owner, ...counts].join(' '));
  }
  lines.push(`Converted flow · ${converted.size} IDs`);
  process.stdout.write(lines.join('\n') + '\n');
}
