#!/usr/bin/env bun
// @io-wall-ok process
import {
  escape,
  field,
  type Page,
  SetupError,
  serveSetup,
} from '@pkgs/os-server-ts/setup-web';
import { findApp } from './mobile-release-asc-check';
import {
  MOBILE_RELEASE_SPEC as spec,
  MOBILE_VALIDATORS as validate,
} from './mobile-release-config';
import { android, androidForm } from './mobile-setup/android';
import {
  dispatch,
  internal,
  type Project,
  project,
  protect,
} from './mobile-setup/github';
import {
  inspectTeam,
  iosForm,
  register,
  release,
  releaseForm,
  review,
} from './mobile-setup/ios';

const scopes = ['ios', 'android', 'links'];
const save =
  '<label><input type="checkbox" name="protect">Create missing main-only mobile environments</label><label><input type="checkbox" name="save" required>Apply these changes, including replacing the indicated GitHub settings</label><button>Apply configuration</button>';
const build =
  '<label><input type="checkbox" name="build">Start an internal TestFlight build from main</label><label><input type="checkbox" name="both">Allow Play internal distribution too if main does not support iOS-only builds</label>';
const install =
  '<p>After processing, check <a href="https://appstoreconnect.apple.com/apps">Apps → TestFlight → Internal Testing</a>. Enable automatic distribution or add the build. Invite your account, then accept the invitation in <a href="https://apps.apple.com/app/testflight/id899247664">TestFlight on iPhone</a> and tap Install.</p>';

async function complete(
  p: Project,
  html: string,
  data: FormData
): Promise<Page> {
  let failed = false;
  if (data.has('build')) {
    try {
      await dispatch(p, data.has('both'));
      html += '<p>Build requested.</p>';
    } catch {
      failed = true;
      html +=
        '<p>Build request unconfirmed. Check Actions before retrying. Older workflows require allowing both internal jobs.</p>';
    }
  }
  return {
    done: true,
    failed,
    html:
      html +
      '<a href="https://github.com/' +
      escape(p.repo) +
      '/actions/workflows/mobile.yml">Check Mobile runs</a>' +
      install,
  };
}

async function existing(p: Project, data: FormData) {
  await protect(p, internal, false);
  const team = field(data, 'team');
  if (
    validate.appleTeamId(team) ||
    (await p.variable('APPLE_TEAM_ID', internal)) !== team ||
    validate.appleBundleId(p.identity.appleBundleId)
  )
    throw new SetupError(
      'Check team and bundle ID. Restart with iOS setup for missing credentials.'
    );
  const names = await p.secretNames();
  if (!spec.iosSecrets.every((name) => names.includes(name)))
    throw new SetupError('Run iOS setup to save the missing signing secrets.');
  for (const name of spec.iosVars)
    if (!(await p.variable(name, internal)))
      throw new SetupError('Missing ' + name);
  return complete(p, '<p>Saved signing settings found.</p>', data);
}

function connection(allowed: string[]) {
  const labels: Record<string, string> = {
    ios: 'Set up TestFlight',
    reuse: 'Use saved TestFlight credentials',
    android: 'Android and Google Play',
    links: 'App links',
  };
  const choices = allowed.includes('ios') ? [...allowed, 'reuse'] : allowed;
  return (
    '<label>Operation<select name="scope">' +
    choices
      .map((s) => '<option value="' + s + '">' + labels[s] + '</option>')
      .join('') +
    '</select></label>' +
    '<p>Use the host GitHub CLI account or a temporary <a href="https://github.com/settings/tokens" target="_blank">GitHub token</a> with repository, environment and Actions access.</p><label>Optional GitHub token<input name="github" type="password"></label><button>Check repository</button>'
  );
}

function settings(p: Project, scope: string) {
  const heading =
    '<p>' +
    escape(p.identity.brandName) +
    ' · <a target="_blank" href="https://github.com/' +
    escape(p.repo) +
    '/settings/environments">' +
    escape(p.repo) +
    '</a></p>';
  if (scope === 'ios') return heading + iosForm(p);
  if (scope === 'reuse')
    return (
      heading +
      '<label>Personal <a target="_blank" href="https://developer.apple.com/account/">Team ID</a><input name="team" required></label>' +
      build +
      '<button>Verify settings and continue</button>'
    );
  if (scope === 'android') return heading + androidForm(p) + save;
  return (
    heading +
    '<p>In <a href="https://play.google.com/console" target="_blank">Play Console → App integrity</a> find the app signing SHA-256 fingerprints.</p><label>Comma-separated fingerprints<input name="fingerprint" required></label><p>Update PLAY_APP_SIGNING_CERTIFICATES in production.</p>' +
    save
  );
}

async function fingerprints(p: Project, data: FormData) {
  const fp = field(data, 'fingerprint');
  if (validate.sha256Fingerprint(fp))
    throw new SetupError(
      'Expected 32 colon-separated hex bytes per fingerprint.'
    );
  await p.save('PLAY_APP_SIGNING_CERTIFICATES', fp, spec.envs.webProduction);
  return { done: true, html: '<p>Production app links updated.</p>' };
}

export function mobileSetup(allowed: string[], connect = project) {
  let current: Project | undefined;
  let scope = '';
  let team: Awaited<ReturnType<typeof inspectTeam>> | undefined;
  let prefix = '';
  let id = '';
  function view() {
    if (!current) return connection(allowed);
    if (!team) return settings(current, scope);
    if (!prefix) return review(team);
    return releaseForm(current, team, id) + build + save;
  }
  async function setupTeam(p: Project, data: FormData) {
    if (!team) {
      team = await inspectTeam(p, data);
      return { html: '' };
    }
    if (!prefix) {
      if (!data.has('verified'))
        throw new SetupError('Verify the account before registration.');
      const registered = await register(p, team);
      id = (await findApp(team.apple, team.bundle))?.id ?? '';
      prefix = registered;
      return { html: '' };
    }
    if (!data.has('save')) throw new SetupError('Confirm the GitHub changes.');
    return complete(p, await release(p, team, prefix, data), data);
  }
  async function submit(data: FormData): Promise<Page> {
    if (!current) {
      scope = field(data, 'scope');
      if (!allowed.includes(scope === 'reuse' ? 'ios' : scope))
        throw new SetupError('Select an available operation.');
      current = await connect(field(data, 'github'));
      return { html: '' };
    }
    const p = current;
    if (scope === 'reuse') return existing(p, data);
    if (scope === 'ios') return setupTeam(p, data);
    if (!data.has('save')) throw new SetupError('Confirm the GitHub changes.');
    return scope === 'android' ? android(p, data) : fingerprints(p, data);
  }
  return { title: 'Mobile release', view, submit };
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  if (args.includes('--help'))
    process.stdout.write(
      'bun run mobile:setup [--ios | --android | --links]\n'
    );
  else {
    if (args.some((a) => !scopes.some((s) => a === '--' + s)))
      throw new SetupError('Use --ios, --android or --links.');
    await serveSetup(
      mobileSetup(args.length ? args.map((a) => a.slice(2)) : scopes)
    );
  }
}
