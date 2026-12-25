// @io-wall-ok network timers
import { SetupError } from '@platform/os-server/tool-form';
import type { Project } from './mobile-release-setup-io';

export const ids = [
  'ADSENSE_CLIENT_ID',
  'ADMOB_ANDROID_APP_ID',
  'ADMOB_ANDROID_UNIT',
  'ADMOB_IOS_APP_ID',
  'ADMOB_IOS_UNIT',
] as const;
export const flag = 'ADSENSE_H5_ENABLED';
export type Values = Record<string, string>;
export type Account = Pick<
  Project,
  'repo' | 'gh' | 'identity' | 'save' | 'variable' | 'vault' | 'prepareVault'
>;
const scope = (name: string) =>
  name.endsWith('_APP_ID') ? 'repository' : 'production';
export function validateIds(values: Values) {
  for (const name of ids) {
    const value = values[name];
    if (!value) continue;
    const pattern =
      name === 'ADSENSE_CLIENT_ID'
        ? /^ca-pub-\d{16}$/
        : name.endsWith('_UNIT')
          ? /^ca-app-pub-\d{16}\/\d{10}$/
          : /^ca-app-pub-\d{16}~\d{10}$/;
    if (!pattern.test(value) || value.includes('pub-3940256099942544'))
      throw new SetupError(
        'Check ' +
          name +
          '. Use your own Google ID. App IDs contain ~ and units contain /.'
      );
  }
}
function validate(values: Values) {
  validateIds(values);
  for (const platform of ['ANDROID', 'IOS']) {
    const app = values['ADMOB_' + platform + '_APP_ID'];
    const unit = values['ADMOB_' + platform + '_UNIT'];
    if (unit && (!app || app.split('~')[0] !== unit.split('/')[0]))
      throw new SetupError(
        platform + ' needs an app ID and rewarded unit from the same publisher.'
      );
  }
  for (const suffix of ['APP_ID', 'UNIT']) {
    const android = values['ADMOB_ANDROID_' + suffix];
    if (android && android === values['ADMOB_IOS_' + suffix])
      throw new SetupError(
        'Android and iOS need different ' +
          suffix.replace('_', ' ') +
          ' values.'
      );
  }
  if (values[flag] === 'true' && !values['ADSENSE_CLIENT_ID'])
    throw new SetupError('Enter the AdSense publisher before enabling H5.');
}

export function plan(current: Values, next: Values) {
  validate(next);
  return [...ids, flag].flatMap((name) => {
    const before = current[name] ?? '';
    const after = next[name] ?? '';
    if (!after && before)
      throw new SetupError(
        'Restore ' + name + '. Empty fields cannot remove settings.'
      );
    return before === after
      ? []
      : [{ name, before, after, scope: scope(name) }];
  });
}

export async function snapshot(p: Account) {
  const values: Values = {};
  await Promise.all(
    ['repository', 'production'].map(async (target) => {
      const prefix =
        target === 'production' ? '/environments/production' : '/actions';
      const output = await p.gh([
        'api',
        'repos/' + p.repo + prefix + '/variables?per_page=100',
        '--paginate',
        '--jq',
        '.variables[] | select(.name | test("^(ADSENSE_CLIENT_ID|ADSENSE_H5_ENABLED|ADMOB_(IOS|ANDROID)_(APP_ID|UNIT))$")) | [.name,.value] | @tsv',
      ]);
      for (const line of output.split('\n')) {
        if (!line) continue;
        const [key, value] = line.split('\t');
        if (!key || !value || scope(key) !== target)
          throw new SetupError(
            'Check the GitHub scope and value of ' +
              key +
              '. Expected ' +
              scope(key ?? '') +
              '.'
          );
        if (key === flag && !['true', 'false'].includes(value))
          throw new SetupError(
            'Set ADSENSE_H5_ENABLED to true or false in GitHub.'
          );
        values[key] = value;
      }
    })
  );
  return values;
}
export async function unchanged(p: Account, current: Values) {
  const fresh = await snapshot(p);
  if ([...ids, flag].some((name) => current[name] !== fresh[name]))
    throw new SetupError(
      'GitHub settings changed. Reload and review the new values.'
    );
  return fresh;
}
export async function apply(p: Account, current: Values, next: Values) {
  const changes = plan(current, next);
  const fresh = await unchanged(p, current);
  for (const change of changes) {
    try {
      await p.save(
        change.name,
        change.after,
        change.scope === 'production' ? 'production' : undefined
      );
    } catch {
      throw new SetupError(
        'Could not verify ' +
          change.name +
          '. Earlier changes may be saved. Reload GitHub before retrying.'
      );
    }
  }
  for (const change of changes) fresh[change.name] = change.after;
  return fresh;
}

function records(body: string, expected: string[]) {
  if (!expected.length) return 'Waiting for IDs';
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.split('#')[0]?.replaceAll(/\s/g, ''));
  const missing = expected.filter(
    (id) => !lines.includes('google.com,' + id + ',DIRECT,f08c47fec0942fa0')
  );
  return missing.length ? 'MISSING ' + missing.join(', ') : 'OK';
}
async function check(
  url: string,
  expected: string[],
  read: (url: string, init: RequestInit) => Promise<Response>
) {
  try {
    const options = {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    } as const;
    let res = await read(url, options);
    const www = url.replace('https://', 'https://www.');
    if (
      !url.endsWith('/ready') &&
      [301, 302, 307, 308].includes(res.status) &&
      res.headers.get('location') === www
    ) {
      await res.body?.cancel();
      res = await read(www, options);
    }
    if (!res.ok) {
      await res.body?.cancel();
      return 'HTTP ' + res.status;
    }
    if (url.endsWith('/ready')) {
      return await readiness(res);
    }
    if (!res.headers.get('content-type')?.startsWith('text/plain'))
      return 'Expected a plain text seller file';
    return records(await res.text(), expected);
  } catch {
    return 'CHECK FAILED — connection, timeout or invalid response';
  }
}
export async function inspect(
  domain: string,
  values: Values,
  read: (url: string, init: RequestInit) => Promise<Response> = fetch
) {
  const publisher = values['ADSENSE_CLIENT_ID']?.slice(3);
  const mobile = new Set<string>();
  for (const name of ['ADMOB_ANDROID_UNIT', 'ADMOB_IOS_UNIT']) {
    const id = values[name]?.slice(7).split('/')[0];
    if (id) mobile.add(id);
  }
  const root = 'https://' + domain;
  const [web, apps, ready] = await Promise.all([
    check(root + '/ads.txt', publisher ? [publisher] : [], read),
    check(root + '/app-ads.txt', [...mobile], read),
    check('https://api.' + domain + '/api/rewards/ready', [], read),
  ]);
  return { web, apps, ready };
}

async function readiness(res: Response) {
  const body: unknown = await res.json();
  return body &&
    typeof body === 'object' &&
    'ready' in body &&
    body.ready === true
    ? 'OK'
    : 'NOT READY';
}
