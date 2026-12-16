
import { sokobanSeedPacks } from '@libs/sokoban-shared-ts/sokoban-seed-packs';
import { sokobanPuzzleContent as c } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
const fails: Record<string, number> = {};
let total = 0, slowest = 0, slowId = '';
for (const pack of sokobanSeedPacks) for (const p of pack.puzzles) {
  total++;
  const init = c.rules.initial(p.definition);
  if (!init.accepted) { fails['invalid'] = (fails['invalid'] ?? 0) + 1; continue; }
  const t = performance.now();
  const h = c.hint!(p.definition, init.state);
  const ms = performance.now() - t;
  if (ms > slowest) { slowest = ms; slowId = p.id; }
  if (h === null) fails[pack.id] = (fails[pack.id] ?? 0) + 1;
}
console.log(JSON.stringify({ total, fails, slowest: Math.round(slowest), slowId }));
