// @io-wall-ok process

import { extractAppWorkload } from '@product/app-shell-server/app-workload';
import { renderPlanMarkdown } from './render-index-plan';

async function main(): Promise<void> {
  const manifest = await extractAppWorkload();
  const mode = (process.argv[2] ?? 'json').trim();
  if (mode === 'markdown') {
    const fakePlan = {
      desired: [],
      actions: [],
      skipped: [],
      kept: [],
    };
    process.stdout.write(
      `${renderPlanMarkdown(fakePlan, manifest)}\n\n## Manifest queries\n\n`
    );
    for (const q of manifest.queries) {
      process.stdout.write(
        `- **${q.name}**: ${String(q.statements.length)} statement(s)\n`
      );
    }
    return;
  }
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}

await main();
