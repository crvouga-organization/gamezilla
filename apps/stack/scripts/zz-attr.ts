import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { TraceMap, eachMapping } from '../../../node_modules/.bun/@jridgewell+trace-mapping@0.3.31/node_modules/@jridgewell/trace-mapping/dist/trace-mapping.mjs';
const dist = process.argv[2]!; const list = readFileSync(process.argv[3]!, 'utf8').trim().split('\n');
const totals = new Map<string, number>();
for (const f of list) {
  if (!f.endsWith('.js')) continue;
  const mapPath = join(dist, f + '.map'); if (!existsSync(mapPath)) { console.error('nomap', f); continue; }
  const code = readFileSync(join(dist, f), 'utf8'); const lines = code.split('\n');
  const map = new TraceMap(readFileSync(mapPath, 'utf8'));
  const segs: { line: number; col: number; src: string | null }[] = [];
  eachMapping(map, (m) => segs.push({ line: m.generatedLine - 1, col: m.generatedColumn, src: m.source }));
  segs.sort((a, b) => a.line - b.line || a.col - b.col);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!; const n = segs[i + 1];
    const end = n && n.line === s.line ? n.col : (lines[s.line]?.length ?? s.col);
    const k = (s.src ?? '?').replace(/^.*?\/(platform|product|apps|node_modules)\//, '$1/');
    totals.set(k, (totals.get(k) ?? 0) + (end - s.col));
  }
}
for (const [k, v] of [...totals].sort((a, b) => b[1] - a[1])) console.log(v + '\t' + k);
