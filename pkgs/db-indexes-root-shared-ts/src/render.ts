import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { IndexPlan, WorkloadManifest } from './types';

export function renderPlanMarkdown(
  plan: IndexPlan,
  manifest: WorkloadManifest
): string {
  const planArg: unknown = plan;
  const manifestArg: unknown = manifest;
  assert.ok(planArg !== undefined, 'plan required');
  assert.ok(manifestArg !== undefined, 'manifest required');
  const lines: string[] = [];
  lines.push('# Index plan');
  lines.push('');
  lines.push(
    `Queries: **${String(manifest.queries.length)}** · Desired indexes: **${String(plan.desired.length)}** · Actions: **${String(plan.actions.length)}**`
  );
  lines.push('');
  if (plan.desired.length > 0) {
    lines.push('## Desired');
    for (const item of plan.desired) {
      const d = present(item, 'plan.desired[i]');
      const cols = d.definition.columns.map((c) => c.name).join(', ');
      const incl =
        d.definition.include.length > 0
          ? ` INCLUDE (${d.definition.include.join(', ')})`
          : '';
      const pred = d.definition.predicate
        ? ` WHERE ${d.definition.predicate}`
        : '';
      lines.push(
        `- \`${d.name}\` on \`${d.definition.table}\` (${cols})${incl}${pred}`
      );
    }
    lines.push('');
  }
  if (plan.actions.length > 0) {
    lines.push('## Actions');
    for (const item of plan.actions) {
      const a = present(item, 'plan.actions[i]');
      lines.push(`- **${a.kind}** \`${a.name}\` (${a.table})`);
    }
    lines.push('');
  }
  if (plan.skipped.length > 0) {
    lines.push('## Skipped');
    const max = Math.min(plan.skipped.length, 50);
    for (let i = 0; i < max; i++) {
      const s = present(plan.skipped[i], 'plan.skipped[i]');
      lines.push(`- \`${s.reason}\`: ${s.detail}`);
    }
    if (plan.skipped.length > max) {
      lines.push(`- …and ${String(plan.skipped.length - max)} more`);
    }
  }
  assert.ok(lines.length > 0, 'markdown non-empty');
  return lines.join('\n');
}
