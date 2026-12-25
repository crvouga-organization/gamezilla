import {
  findWorkspaceRoot,
  readWorkspaces,
} from '@platform/fs-server/workspaces';

const workspaces = readWorkspaces(findWorkspaceRoot(import.meta.dirname));

export function soundSourceKey(source: string): string {
  try {
    const url = new URL(source);
    for (const { path } of workspaces) {
      const marker = `/${path}/assets/`;
      const start = url.pathname.indexOf(marker);
      if (start >= 0 && start + marker.length < url.pathname.length)
        return url.pathname.slice(start + 1);
    }
    return source;
  } catch {
    return source;
  }
}
