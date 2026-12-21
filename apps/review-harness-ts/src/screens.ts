import type { ScreenReport } from '@pkgs/experience-harness-ts/contracts';

export type Screen = ScreenReport['rows'][number];
export const statuses = [
  'pass',
  'fail',
  'unverified',
  'infrastructure',
  'not-applicable',
] as const satisfies readonly Screen['status'][];
export type Filters = Record<string, string>;
export type Entry = {
  screen: Screen;
  fields: Record<string, string[]>;
  search: string;
};
export function gameKey(value: string) {
  return value.toLowerCase().replaceAll(/[-_ ]/g, '');
}
export function indexScreens(report: ScreenReport, unavailable: Set<string>) {
  const games = new Map(report.games.map((game) => [gameKey(game), game]));
  const choices = new Map<string, Set<string>>();
  const rows = report.rows.map((row): Entry => {
    const screen = withEvidence(row, unavailable);
    const { title, storyName, width, height, globals, status, findings } =
      screen;
    const game =
      globals['spaceGame'] ??
      title
        .split('/')
        .map((part) => games.get(gameKey(part)))
        .find(Boolean);
    const fields: Entry['fields'] = {
      Status: [status],
      Screen: [title],
      State: [storyName],
      Game: game ? [game] : [],
      Viewport: [`${`${width} × `}${height}`],
      Orientation: [
        width === height ? 'Square' : width > height ? 'Landscape' : 'Portrait',
      ],
      Evidence: [comparison(screen)],
      Category: [...new Set(findings.map((f) => f.category))],
      Rule: [...new Set(findings.map((f) => f.rule))],
    };
    for (const [key, value] of Object.entries(globals))
      fields['Global · ' + key] = [value];
    for (const [key, values] of Object.entries(fields)) {
      if (!values.length) continue;
      const options = choices.get(key) ?? new Set<string>();
      for (const value of values) options.add(value);
      choices.set(key, options);
    }
    return {
      screen,
      fields,
      search: [
        screen.key,
        screen.storyId,
        screen.reason,
        ...Object.values(fields).flat(),
        ...Object.keys(screen.metrics),
        ...findings.flatMap((f) => [f.detail, f.target]),
      ]
        .join(' ')
        .toLowerCase(),
    };
  });
  return { rows, choices };
}
function withEvidence(row: Screen, unavailable: Set<string>): Screen {
  if (unavailable.size === 0 && (row.image || row.status !== 'pass'))
    return row;
  const image =
    row.image && !unavailable.has(row.image) ? row.image : undefined;
  const previousImage =
    row.previousImage && !unavailable.has(row.previousImage)
      ? row.previousImage
      : undefined;
  if (!image && row.status === 'pass')
    return {
      ...row,
      image,
      previousImage,
      status: 'unverified',
      reason: 'Pass reported without an available screenshot.',
    };
  return { ...row, image, previousImage };
}
export function comparison(screen: Screen) {
  if (!screen.image) return 'No current image';
  if (!screen.previousImage) return 'No comparison';
  return screen.image === screen.previousImage ? 'Unchanged' : 'Changed';
}
export function filterScreens(rows: Entry[], filters: Filters, query: string) {
  const text = query.trim().toLowerCase();
  const selected = Object.entries(filters).filter(([, value]) => value);
  return rows.filter(
    ({ fields, search, screen }) =>
      search.includes(text) &&
      selected.every(([key, value]) => fields[key]?.includes(value)) &&
      (!filters['Category'] ||
        !filters['Rule'] ||
        screen.findings.some(
          (f) =>
            f.category === filters['Category'] && f.rule === filters['Rule']
        ))
  );
}
export function matrix(rows: Entry[], dimension: string) {
  const groups = new Map<string, Record<Screen['status'], number>>();
  for (const { screen, fields } of rows) {
    for (const value of fields[dimension] ?? []) {
      const group = groups.get(value) ?? {
        pass: 0,
        fail: 0,
        unverified: 0,
        infrastructure: 0,
        'not-applicable': 0,
      };
      group[screen.status]++;
      groups.set(value, group);
    }
  }
  return [...groups].sort(([a], [b]) =>
    a.localeCompare(b, 'en', { numeric: true })
  );
}
