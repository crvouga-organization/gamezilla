// @io-wall-ok process
import { spawnSync } from 'node:child_process';
import { isSpecFile } from './spec-path';

export type Commit = {
  readonly sha: string;
  readonly subject: string;
  readonly files: readonly string[];
};

export { isSpecFile };

const SPEC_SUBJECT = /^(?:spec(\([^)]*\))?|docs\(specs\))!?:/;
const SPEC_SIDE_FILES = [
  /^docs\/.*\.md$/,
  /^(?:(?:apps|libs|pkgs)|platform\/[^/]+|product\/(?:games\/[^/]+|(?!games\/)[^/]+))\/[^/]+\/docs\/.*\.md$/,
  /(?:^|\/)STEPS_CATALOG\.md$/,
];

export function isSpecSideFile(path: string): boolean {
  return SPEC_SIDE_FILES.some((rule) => rule.test(path));
}

export function ownershipViolations(
  commits: readonly Commit[]
): readonly string[] {
  const out: string[] = [];
  for (const commit of commits) {
    const specs = commit.files.filter(isSpecFile);
    const other = commit.files.filter(
      (f) => !isSpecFile(f) && !isSpecSideFile(f)
    );
    const label = `${commit.sha.slice(0, 10)} "${commit.subject}"`;
    const rulebookUsesDocsSubject =
      commit.files.includes('specs/README.md') &&
      commit.subject.startsWith('docs(specs)');
    if (specs.length === 0) {
      if (SPEC_SUBJECT.test(commit.subject)) {
        out.push(
          `${label}: a spec commit must change a spec (a .feature or a file under a specs folder)`
        );
      }
      continue;
    }
    if (!SPEC_SUBJECT.test(commit.subject) || rulebookUsesDocsSubject) {
      out.push(
        `${label}: changes ${specs.join(', ')} but is not a spec commit — a specs folder is the spec writer's; commit spec changes separately with a "spec:" or "docs(specs):" subject`
      );
    }
    if (other.length > 0) {
      out.push(
        `${label}: mixes specs with ${other.join(', ')} — a spec commit changes only specs folders, features and docs`
      );
    }
  }
  return out;
}

export function stagedViolations(files: readonly string[]): readonly string[] {
  const specs = files.filter(isSpecFile);
  const other = files.filter((f) => !isSpecFile(f) && !isSpecSideFile(f));
  if (specs.length > 0 && other.length > 0) {
    return [
      `staged specs (${specs.join(', ')}) together with ${other.join(', ')} — commit the spec change on its own with a "spec:" or "docs(specs):" subject`,
    ];
  }
  return [];
}

export function mergeStagedViolations(
  staged: readonly string[],
  changedFromIncoming: readonly string[],
  changedFromAutomatic?: readonly string[]
): readonly string[] {
  const changed = new Set(changedFromIncoming);
  const authored = new Set(changedFromAutomatic);
  return stagedViolations(
    staged.filter(
      (file) =>
        changed.has(file) &&
        (changedFromAutomatic === undefined ||
          !isSpecFile(file) ||
          authored.has(file))
    )
  );
}

function git(root: string, args: readonly string[]): string {
  const result = spawnSync('git', [...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
  return result.stdout;
}

export function commitsInRange(root: string, range: string): readonly Commit[] {
  const shas = git(root, ['rev-list', '--reverse', range])
    .split('\n')
    .filter((s) => s.length > 0);
  return shas.map((sha) => ({
    sha,
    subject: git(root, ['log', '-1', '--format=%s', sha]).trim(),
    files: git(root, [
      'diff-tree',
      '--no-commit-id',
      '--no-renames',
      '--name-only',
      '-z',
      '-r',
      '--root',
      sha,
    ])
      .split('\0')
      .filter((f) => f.length > 0),
  }));
}
