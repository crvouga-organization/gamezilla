// @io-wall-ok filesystem environment
import { readFileSync } from 'node:fs';
import { plugin } from 'bun';

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((entry) => typeof entry === 'string')
  );
}

function parseCssModuleMap(
  raw: string
): Readonly<Record<string, Readonly<Record<string, string>>>> {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) return {};
  const result: Record<string, Readonly<Record<string, string>>> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (isStringRecord(value)) result[key] = value;
  }
  return result;
}

const mapPath = process.env['FRESH_LANDING_CSS_MODULES'];
if (mapPath !== undefined && mapPath !== '') {
  const modules = parseCssModuleMap(readFileSync(mapPath, 'utf8'));
  plugin({
    name: 'fresh-landing-css-modules',
    setup(build) {
      build.onLoad({ filter: /\.module\.css$/ }, (args) => {
        const classes = modules[args.path];
        if (classes === undefined) return undefined;
        return {
          contents: `export default ${JSON.stringify(classes)};`,
          loader: 'js',
        };
      });
    },
  });
}
