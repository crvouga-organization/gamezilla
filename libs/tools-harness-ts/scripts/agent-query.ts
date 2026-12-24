// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { context, testFile } from './agent-context';
import {
  agentWorkspace,
  inPath,
  inventory,
  isSource,
  owner,
  workspaces,
} from './agent-files';
import { graph, traverse } from './agent-graph';
import type { Options, Report } from './agent-output';
import { semantic } from './agent-semantic';
import { api } from './agent-symbols';
import { parseJson } from './json-narrow';
import { isPackageManifest } from './lint-package-shapes';
import { sourceImports } from './source-imports';

function showDetails(o: Options) {
  return Boolean((o.path && !o.dep) || o.symbol || o.query);
}
function moduleRows(
  o: Options,
  modules: string[],
  dir: string,
  matches: boolean
) {
  const details: string[] = [];
  const topic = o.query.toLowerCase();
  if (!showDetails(o)) return details;
  for (const path of modules) {
    if (!inPath(path, dir) || (!matches && !path.includes(topic))) continue;
    if (o.symbol && !readFileSync(path, 'utf8').includes(o.symbol)) continue;
    const names = api(path)
      .map((e) => e.name)
      .filter((n) => !o.symbol || n.includes(o.symbol));
    if (names.length)
      details.push('  ' + path.slice(dir.length + 1) + ' ' + names.join(', '));
  }
  return details;
}
function dependencySummary(
  o: Options,
  w: ReturnType<typeof workspaces>[number]
) {
  if (o.dep) {
    const requested = w.deps[o.dep];
    const root = parseJson(
      readFileSync('package.json', 'utf8'),
      isPackageManifest,
      'root'
    );
    return (
      o.dep +
      ' ' +
      (requested === 'catalog:'
        ? (root.catalog?.[o.dep] ?? requested)
        : requested)
    );
  }
  const deps = Object.keys(w.deps)
    .filter((d) => agentWorkspace().byName.has(d))
    .sort();
  return o.verbose ? deps.join(' ') : String(deps.length);
}
function overview(o: Options, files: string[]) {
  const rows: string[] = [];
  const topic = o.query.toLowerCase();
  const modules = files.filter(
    (p) => isSource(p) && inPath(p, o.path) && !testFile.test(p)
  );
  for (const w of workspaces(files)) {
    if (o.path && !inPath(w.dir, o.path) && !inPath(o.path, w.dir)) continue;
    if (o.dep && !Object.hasOwn(w.deps, o.dep)) continue;
    const matches = w.name.toLowerCase().includes(topic);
    const details = moduleRows(o, modules, w.dir, matches);
    if ((!matches || o.symbol) && !details.length) continue;
    const edge = dependencySummary(o, w);
    rows.push(
      `${w.name} [${w.category}] deps ${edge} entry ${w.entry}`,
      ...details
    );
  }
  return { rows };
}

function edgeRow(path: string, d: number, cmd: string) {
  const kind = testFile.test(path) ? 'test?' : 'module';
  const names = cmd === 'impact' && d <= 1 ? api(path).map((a) => a.name) : [];
  return (
    'd' +
    d +
    ' ' +
    kind +
    ' ' +
    path +
    (names.length ? ' exports ' + names.join(', ') : '')
  );
}
function relationships(o: Options, files: string[], root: string) {
  const g = graph(files);
  const reverse = o.cmd !== 'deps';
  const edges = reverse ? g.reverse : g.imports;
  const paths = traverse(edges, root, o.depth);
  const packages = new Set<string>();
  const rows: string[] = [];
  let deeper = false;
  for (const [path, d] of paths) {
    if (d === o.depth && edges.get(path)?.some((p) => !paths.has(p)))
      deeper = true;
    if (!inPath(path, o.path)) continue;
    if (o.cmd === 'tests' && !testFile.test(path)) continue;
    const dir = owner(path);
    packages.add(dir);
    rows.push(edgeRow(path, d, o.cmd));
  }
  if (o.cmd === 'impact')
    rows.unshift('owners ' + [...packages].sort().join(' '));
  return {
    rows,
    note: `Static imports incl. types. Test relevance inferred.${deeper ? ' Depth truncated. Raise --depth.' : ''}`,
  };
}

function fileQuery(o: Options, files: string[]): Report {
  const path = o.query;
  if (!files.includes(path) || !isSource(path))
    throw new Error('Expected indexed .ts or .tsx file relative to root');
  if (o.cmd === 'imports')
    return {
      rows: sourceImports(readFileSync(path, 'utf8'), path).map(
        (i) => (i.typeOnly ? 'type ' : '') + i.specifier
      ),
    };
  if (o.cmd === 'exports')
    return {
      rows: api(path).map((a) => a.line.slice(path.length + 1) + ' ' + a.name),
      note: path,
    };
  return relationships(o, files, path);
}

function scope(o: Options) {
  if (['imports', 'exports'].includes(o.cmd)) return o.query;
  if (['symbol', 'signature', 'map'].includes(o.cmd) && o.path) {
    if (o.cmd === 'map') return owner(o.path) || o.path;
    return o.path;
  }
  return undefined;
}
export function query(o: Options): Report {
  const files = inventory(scope(o));
  if (o.cmd === 'stats') {
    const { imports, parsed } = graph(files);
    return {
      rows: [
        `${workspaces(files).length} workspaces, ${imports.size} sources, ${parsed} parsed, ${imports.size - parsed} cached`,
        `${[...imports.values()].reduce((sum, edges) => sum + edges.length, 0)} local import edges`,
      ],
    };
  }
  if (o.cmd === 'map') return overview(o, files);
  if (o.cmd === 'context') return context(o, files);
  if (
    [
      'inspect',
      'refs',
      'symbol',
      'callers',
      'implementations',
      'signature',
    ].includes(o.cmd)
  )
    return semantic(o, files);
  if (['imports', 'exports', 'deps', 'impact', 'tests'].includes(o.cmd))
    return fileQuery(o, files);
  throw new Error('Unknown command. See bun agent help');
}
