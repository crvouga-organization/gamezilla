#!/usr/bin/env bun
// @io-wall-ok filesystem process

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  findMarkdownLocationViolations,
  findNamingViolations,
} from '../naming/naming-rules';
import { workspaceLayoutViolations } from './workspace-layout';
import { repositoryWorkspace } from './workspace-model';

const ROOT = join(import.meta.dirname, '../../../..');

const listing = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
);

const files = listing
  .split('\0')
  .filter((path) => path.length > 0 && existsSync(join(ROOT, path)));
const violations = findNamingViolations(files);

if (violations.length > 0) {
  const lines = violations.map((v) => {
    const parent = v.path.includes('/')
      ? v.path.slice(0, v.path.lastIndexOf('/') + 1)
      : '';
    return `  ${v.kind === 'dir' ? 'dir ' : 'file'}  ${v.path}  →  ${parent}${v.suggested}`;
  });
  console.error(
    `[lint:naming] ${violations.length} path(s) break the naming convention ` +
      '(Markdown docs SCREAMING_SNAKE_CASE.md, everything else lower-kebab-case):\n' +
      `${lines.join('\n')}\n\n` +
      'Preview the fix with `bun run naming:fix`, apply with `bun run naming:fix --write`.'
  );
  process.exit(1);
}

const misplaced = findMarkdownLocationViolations(files);
if (misplaced.length > 0) {
  console.error(
    `[lint:naming] ${misplaced.length} Markdown file(s) outside a docs/ tree ` +
      '(exceptions: root AGENTS/CONTRIBUTING/SECURITY/THIRD_PARTY_NOTICES/CHANGELOG, ' +
      'any README.md / LICENSE.md, .agents/skills/**/SKILL.md, .github/ templates):\n' +
      `${misplaced.map((v) => `  file  ${v.path}  →  ${v.suggested}`).join('\n')}`
  );
  process.exit(1);
}

const workspace = repositoryWorkspace();
if (workspace.modern) {
  const problems = workspaceLayoutViolations(workspace, files);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
}
