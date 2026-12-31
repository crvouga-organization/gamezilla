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
