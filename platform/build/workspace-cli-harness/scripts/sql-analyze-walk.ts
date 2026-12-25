import { isNode, type Node, pushReverse } from './sql-analyze-nodes';
import {
  type Report,
  WALK_LIMIT,
  WALK_LIMIT_DETAIL,
} from './sql-analyze-report';

export function walkNodes(
  value: unknown,
  visit: (node: Node) => boolean,
  report: Report
): void {
  const pending: unknown[] = [value];
  for (let steps = 0; steps < WALK_LIMIT; steps += 1) {
    if (pending.length === 0) return;
    const current = pending.pop();
    if (Array.isArray(current)) {
      pushReverse(pending, current);
      continue;
    }
    if (!isNode(current) || !visit(current)) continue;
    pushReverse(pending, Object.values(current));
  }
  if (pending.length > 0) report.add('sql-unsupported', WALK_LIMIT_DETAIL);
}
