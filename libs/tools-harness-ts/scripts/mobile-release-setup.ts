import { field, type Page, SetupError } from '@pkgs/os-server-ts/tool-form';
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
  keyForm,
  recordForm,
  register,
  release,
  releaseForm,
  review,
} from './mobile-release-setup-steps';
import { confirmed, connected } from './mobile-setup/connection';

async function complete(
  p: Project,
  signing: Awaited<ReturnType<typeof release>> | { source: 'existing' },
  data: FormData
): Promise<Page> {
  let failed = false;
  if (data.has('build')) {
    try {
      await dispatch(p, data.has('both'));
    } catch {
      failed = true;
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
    content: {
      task: 'distribution',
      repo: p.repo,
      signing,
      result: failed
        ? 'unconfirmed'
        : data.has('build')
          ? 'requested'
          : 'skipped',
    },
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
  return complete(p, { source: 'existing' }, data);
}

export function iosTool(connect = project) {
  return connected(
    'TestFlight',
    (p, initial) => {
      const scope = field(initial, 'scope');
      if (scope === 'reuse')
        return {
          view: () => ({ task: 'reuse-signing' }),
          submit: (data) => existing(p, data),
        };
      if (scope !== 'ios')
        throw new SetupError('Select a TestFlight operation.');
      return enrollment(p);
    },
    connect,
    {
      ...iosAgent(connect),
      testFlight: true,
    }
  );
}
function teamSelection(data: FormData) {
  const next = { team: field(data, 'team'), bundle: field(data, 'bundle') };
  const problem =
    validate.appleTeamId(next.team) ?? validate.appleBundleId(next.bundle);
  if (problem) throw new SetupError(problem);
  return next;
}

function enrollment(p: Project) {
  let team: Awaited<ReturnType<typeof inspectTeam>> | undefined;
  let selection: { team: string; bundle: string } | undefined;
  let prefix = '';
  let id = '';
  function view() {
    if (!selection) return iosForm(p);
    if (!team) return keyForm(p, selection.team);
    if (!prefix) return review(team);
    if (!id) return recordForm(p, team);
    return releaseForm(p, team, id);
  }
  async function submit(data: FormData) {
    if (!prefix && data.has('changeTeam')) {
      selection = undefined;
      team = undefined;
      return { content: '' };
    }
    if (!selection) {
      selection = teamSelection(data);
      return { content: '' };
    }
    if (!team) {
      data.set('team', selection.team);
      data.set('bundle', selection.bundle);
      team = await inspectTeam(p, data);
      return { content: '' };
    }
    if (!prefix) {
      if (!data.has('verified'))
        throw new SetupError('Verify the account before registration.');
      prefix = await register(p, team);
      id = (await findApp(team.apple, team.bundle))?.id ?? '';
      return { content: '' };
    }
    if (!id) {
      id = await requireApp(team);
      return { content: '' };
    }
    confirmSigning(data);
    return complete(p, await release(p, team, prefix, data), data);
  }

  return { view, submit };
}

async function requireApp(team: Awaited<ReturnType<typeof inspectTeam>>) {
  const app = await findApp(team.apple, team.bundle);
  if (!app)
    throw new SetupError(
      'Apple has not returned this app yet. Check the team and bundle ID, then try again.'
    );
  return app.id;
}

function confirmSigning(data: FormData) {
  confirmed(data);
  const sign = field(data, 'sign');
  if (!['generate', 'reuse', 'upload'].includes(sign))
    throw new SetupError('Choose a signing method.');
  const cert = data.get('cert');
  if (sign === 'upload' && !data.get('password'))
    throw new SetupError('Enter the password for your .p12 certificate.');
  if (sign === 'upload' && (!(cert instanceof Blob) || !cert.size))
    throw new SetupError(
      'Open the .p12 section and choose your certificate file.'
    );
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
      content: '',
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
  data.set('save', 'on');
  confirmSigning(data);
  const prefix = await register(p, t);
  if (!(await findApp(t.apple, t.bundle)))
    throw new SetupError(
      'Identifier registered. Create the iOS app in https://appstoreconnect.apple.com/apps with this bundle ID before retrying.'
    );
  return complete(p, await release(p, t, prefix, data), data);
}
