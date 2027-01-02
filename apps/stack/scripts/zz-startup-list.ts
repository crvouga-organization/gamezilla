import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { actorBootReference, dynamicChunkPreloads, staticChunkImports, startupCodeBudgetBytes } from './bundle-budget';
import { builtChunkNames, withBuiltNames } from './bundle-closure';
const dist = process.argv[2]!;
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const chunkNames = builtChunkNames(html);
const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((entry) => {
  const absolute = join(entry.parentPath, entry.name);
  const path = absolute.slice(dist.length + 1).replaceAll('\\', '/');
  if (!path.endsWith('.js')) return { path, bytes: statSync(absolute).size };
  const source = readFileSync(absolute, 'utf8');
  return withBuiltNames({ path, bytes: statSync(absolute).size, imports: path.startsWith('assets/') ? staticChunkImports(source) : [], actorBoot: actorBootReference(source), preloads: dynamicChunkPreloads(source) }, chunkNames);
});
console.error('total', startupCodeBudgetBytes(files as never, html));
for (const f of files) {
  const probe = files.map((g) => ({ ...g, bytes: g === f ? 1 : 0 }));
  if (startupCodeBudgetBytes(probe as never, html) > 0) console.log(f.bytes + '\t' + f.path);
}
