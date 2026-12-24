import { resolve } from 'node:path';
import { wallOsFs } from '@platform/fs-server/wall-os-fs';
import { readWorkspaces } from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import type { Plugin } from 'vite';
import { walkDepthFirst } from './depth-first.ts';

const CONDITIONS = ['browser', 'import', 'default'] as const;
const { pathExists } = wallOsFs();

type ExportTarget = unknown;

export type WorkspaceResolverOptions = {
  readonly repoRoot: string;
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function targetCandidates(target: ExportTarget): readonly string[] {
  const candidates: string[] = [];
  walkDepthFirst([target], (node) => {
    if (typeof node === 'string') {
      candidates.push(node);
      return [];
    }
    if (isStringList(node)) {
      candidates.push(...node);
      return [];
    }
    if (!isRecord(node)) return [];
    return CONDITIONS.map((key) => node[key]).filter(
      (child) => child !== undefined
    );
  });
  return candidates;
}

export function expandExportTargets(
  exportsMap: Readonly<Record<string, ExportTarget>>,
  subpath: string
): readonly string[] {
  const exact = exportsMap[subpath];
  if (exact !== undefined) return targetCandidates(exact);
  const patterns = Object.entries(exportsMap).sort(
    ([a], [b]) => b.indexOf('*') - a.indexOf('*') || b.length - a.length
  );
  for (const [pattern, target] of patterns) {
    const star = pattern.indexOf('*');
    if (star === -1) continue;
    const head = pattern.slice(0, star);
    const tail = pattern.slice(star + 1);
    if (
      subpath.length < head.length + tail.length ||
      !subpath.startsWith(head) ||
      !subpath.endsWith(tail)
    ) {
      continue;
    }
    const wildcard = subpath.slice(head.length, subpath.length - tail.length);
    return targetCandidates(target).map((t) => t.replaceAll('*', wildcard));
  }
  return [];
}

export function workspaceExportsResolver(
  options: WorkspaceResolverOptions
): Plugin {
  const indexWorkspaces = () =>
    new Map(
      readWorkspaces(options.repoRoot).map((workspace) => [
        workspace.name,
        workspace,
      ])
    );
  let workspaces = indexWorkspaces();
  const resolvedCache = new Map<string, string | null>();
  return {
    name: 'workspace-exports-resolver',
    enforce: 'pre',
    watchChange(_id, change) {
      if (change.event !== 'update' || _id.endsWith('/package.json')) {
        resolvedCache.clear();
        workspaces = indexWorkspaces();
      }
    },
    resolveId(source) {
      const cached = resolvedCache.get(source);
      if (cached !== undefined) return cached;
      const firstSlash = source.indexOf('/');
      const subpathStart = source.indexOf(
        '/',
        source.startsWith('@') ? firstSlash + 1 : 0
      );
      const name = subpathStart === -1 ? source : source.slice(0, subpathStart);
      const workspace = workspaces.get(name);
      if (workspace === undefined) return null;
      const exports = workspace.manifest['exports'];
      if (!isRecord(exports)) {
        resolvedCache.set(source, null);
        return null;
      }
      const subpath =
        subpathStart === -1 ? '.' : `.${source.slice(subpathStart)}`;
      for (const target of expandExportTargets(exports, subpath)) {
        const abs = resolve(workspace.directory, target);
        if (pathExists(abs)) {
          const hit = slashPath(abs);
          resolvedCache.set(source, hit);
          return hit;
        }
      }
      resolvedCache.set(source, null);
      return null;
    },
  };
}
