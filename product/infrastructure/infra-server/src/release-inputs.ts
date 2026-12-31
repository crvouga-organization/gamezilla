export type ReleaseComponent = 'web' | 'api';

const serverTools =
  /\/(?:app-shell-vite|feedback|fs|sql-client-sqlite-web|vite-exports)-server\//;
const apiStack =
  /^apps\/stack\/(?:src\/(?:worker|asset-fallback|public-content|retained-assets?|retained-asset-store|room-storage-archive)\.ts|scripts\/(?:split-worker|worker-module-plugins)\.ts|wrangler\.toml)$/;
const webStack =
  /^apps\/stack\/(?:public\/|index\.html|vite\.config\.mts|src\/(?:boot|main|root|full-browser-runtime|polyfill|fresh-landing|boot-import)|scripts\/(?:cached-lingui-macro|dist-headers|release-headers)\.ts)/;

export function affectsWebDeployment(path: string) {
  if (/^(docs|\.agents|\.vscode|\.idea)\//.test(path)) return false;
  if (/^\.github\//.test(path))
    return (
      path === '.github/workflows/deploy-web.yml' ||
      path.startsWith('.github/actions/setup/')
    );
  if (/^apps\//.test(path) && !/^apps\/(stack|api)\//.test(path)) return false;
  return !/(^|\/)(?:tests|specs|__tests__|__snapshots__)(?:\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$|\.md$/i.test(
    path
  );
}

export function componentInput(part: ReleaseComponent, path: string) {
  if (!affectsWebDeployment(path)) return false;
  if (path.endsWith('/package.json')) return true;
  if (apiStack.test(path) || path.startsWith('apps/api/'))
    return part === 'api';
  if (webStack.test(path) || path.endsWith('.css')) return part === 'web';
  if (/-client\//.test(path)) return part === 'web';
  if (/-server\//.test(path) && !serverTools.test(path)) return part === 'api';
  return true;
}
