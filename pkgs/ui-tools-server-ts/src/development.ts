import { escape, type Request } from './operation';
export function workspaceAccess() {
  return `<h3>1. Check GitHub access</h3><p>Leave this blank to use your existing login. To switch accounts, <a href="https://github.com/settings/tokens/new?description=Workspace&amp;scopes=repo,read:org,gist" target="_blank">create a GitHub token</a> with repo, read:org and gist access. Choose an expiration and copy the token here.</p>
      <label>GitHub token<input name="github" type="password"></label><small>GitHub CLI may store the token in a local file if the keychain is unavailable.</small>
      <h3>2. Connect remote caching (optional)</h3><p>Open <a href="https://vercel.com/account/tokens" target="_blank">Vercel Access Tokens</a>, create a token for your team and copy it here. Turborepo saves it in a local config file.</p>
      <label>Vercel token<input type="password" name="cache"></label><button>Configure access</button>`;
}
export function rotation(data: Request<'rotate-token'>) {
  return (
    '<p>Save a token for ' +
    escape(data.team) +
    ' in GitHub. Automatic rotation uses the host Vercel CLI and revokes older tokens named ' +
    escape(data.token) +
    ' after saving.</p><label><a href="https://vercel.com/account/tokens" target="_blank">Existing Vercel token</a><input type="password" name="token"></label><label><input type="checkbox" name="rotate">Create and rotate automatically instead</label><label>Optional GitHub token when signed out<input type="password" name="github"></label><label><input type="checkbox" name="local">Also save to this host’s Turborepo config</label><button>Update token</button>'
  );
}
export function secrets(data: Request<'configure-secrets'>) {
  return (
    '<p>' +
    escape(data.repo) +
    ' · ' +
    escape(data.environment) +
    '. Shared values go to production or the repository. Blank fields are skipped. Submitted values replace remote entries.</p>' +
    data.entries
      .map(
        (s) =>
          '<label>' +
          escape(s.name) +
          (s.managed ? ' (normally managed by infrastructure)' : '') +
          '<input type="password" name="' +
          escape(s.name) +
          '" autocomplete="new-password"><small>' +
          escape(s.hint) +
          '</small></label>'
      )
      .join('') +
    (data.requested
      ? '<label>Optional <a target="_blank" href="https://github.com/settings/personal-access-tokens/new">GitHub token</a> if the host is signed out<input type="password" name="_token"></label><button>Save supplied values</button>'
      : '<p>No missing fields.</p><button>Finish</button>')
  );
}
export function simulators(data: Request<'simulators'>) {
  return (
    '<p>Open on the Mac running this command.</p>' +
    data.devices
      .map(
        (s) =>
          '<label><input type="checkbox" name="device" value="' +
          escape(s.id) +
          '">' +
          escape(s.name) +
          '</label>'
      )
      .join('') +
    '<button>Open selected simulators</button>'
  );
}
export function database(data: Request<'database'>) {
  return (
    '<p>Local database on port ' +
    escape(String(data.port)) +
    '. Queries run as the local database administrator. Changes take effect immediately.</p><label>SQL<textarea name="sql" rows="9" maxlength="65536" required>SELECT current_database();</textarea></label><button>Execute SQL</button>'
  );
}
export function queryResult(output: string) {
  return (
    '<h2>Query complete</h2><pre>' +
    escape(output.slice(0, 200000)) +
    '</pre>' +
    (output.length > 200000 ? '<p>Output truncated.</p>' : '')
  );
}
export function workflows(data: Request<'workflows'>) {
  const url = 'https://github.com/' + escape(data.repo) + '/actions';
  return data.finished
    ? '<a href="' + url + '">GitHub Actions</a>'
    : '<p><a href="' +
        url +
        '" target="_blank">Open ' +
        escape(data.repo) +
        ' workflows</a></p><button>Finish</button>';
}
