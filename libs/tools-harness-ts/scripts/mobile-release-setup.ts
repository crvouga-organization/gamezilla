import {
  escape,
  field,
  type Page,
  SetupError,
} from '@pkgs/os-server-ts/tool-form';
import { findApp } from './mobile-release-asc-check';
import {
  MOBILE_RELEASE_SPEC as spec,
  MOBILE_VALIDATORS as validate,
} from './mobile-release-config';
import {
  dispatch,
  internal,
  type Project,
  project,
  protect,
} from './mobile-release-setup-io';
import {
  inspectTeam,
  iosForm,
  register,
  release,
  releaseForm,
  review,
} from './mobile-release-setup-steps';
import { confirmed, connected, save } from './mobile-setup/connection';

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
    data: {
      repo: p.repo,
      build: failed
        ? 'unconfirmed'
        : data.has('build')
          ? 'requested'
          : 'skipped',
      actions: 'https://github.com/' + p.repo + '/actions/workflows/mobile.yml',
    },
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

export function iosTool(connect = project) {
  return connected(
    'TestFlight',
    (p, initial) => {
      const scope = field(initial, 'scope');
      if (scope === 'reuse')
        return {
          view: () =>
            '<label>Personal <a target="_blank" href="https://developer.apple.com/account/">Team ID</a><input name="team" required></label>' +
            build +
            '<button>Verify settings and continue</button>',
          submit: (data) => existing(p, data),
        };
      if (scope !== 'ios')
        throw new SetupError('Select a TestFlight operation.');
      return enrollment(p);
    },
    connect,
    {
      ...iosAgent(connect),
      options:
        '<label>Operation<select name="scope"><option value="ios">Set up TestFlight</option><option value="reuse">Use saved TestFlight credentials</option></select></label>',
    }
  );
}
function enrollment(p: Project) {
  let team: Awaited<ReturnType<typeof inspectTeam>> | undefined;
  let prefix = '';
  let id = '';
  function view() {
    if (!team) return iosForm(p);
    if (!prefix) return review(team);
    return releaseForm(p, team, id) + build + save;
  }
  async function submit(data: FormData) {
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
    confirmed(data);
    return complete(p, await release(p, team, prefix, data), data);
  }

  return { view, submit };
}

function iosAgent(connect: typeof project) {
  return {
    inputs: {
      scope: ['review', 'reuse', 'ios'],
      team: 'string',
      issuer: 'string',
      keyId: 'string',
      bundle: 'string',
      pem: 'file',
      owner: 'string',
      sign: ['generate', 'upload', 'reuse'],
      cert: 'file',
      password: 'string',
      protect: 'boolean',
      invite: 'boolean',
      group: 'string',
      email: 'string',
      build: 'boolean',
      both: 'boolean',
    },
    required: ['scope', 'team'],
    writes:
      'ios registers the identifier and configures signing and GitHub. build requests TestFlight. both allows Play fallback.',
    notes:
      'reuse checks saved credentials with team. review checks team, issuer, bundle and pem (.p8 path, keyId inferred from AuthKey filename). ios also requires expected personal owner email and sign. upload needs cert (.p12 path) and password. invite requires email and group. protect creates missing environments.',
    execute: (data: FormData) => runIos(connect, data),
  } as const;
}
async function runIos(connect: typeof project, data: FormData) {
  const scope = field(data, 'scope');
  const p = await connect(field(data, 'github'));
  if (scope === 'reuse') return existing(p, data);
  const t = await inspectTeam(p, data);
  if (scope === 'review')
    return {
      done: true,
      html: '',
      data: {
        team: t.team,
        owner: t.owner,
        evidence: t.evidence,
        bundle: t.bundle,
      },
    };
  if (
    scope !== 'ios' ||
    !t.owner ||
    field(data, 'owner').toLowerCase() !== t.owner.toLowerCase()
  )
    throw new SetupError(
      'Confirm the expected personal account holder using scope review.'
    );
  const sign = field(data, 'sign');
  if (!sign || (sign === 'upload' && !data.has('cert')))
    throw new SetupError(
      'Choose signing and supply the certificate for upload.'
    );
  const prefix = await register(p, t);
  if (!(await findApp(t.apple, t.bundle)))
    throw new SetupError(
      'Identifier registered. Create the iOS app in https://appstoreconnect.apple.com/apps with this bundle ID before retrying.'
    );
  return complete(p, await release(p, t, prefix, data), data);
}
