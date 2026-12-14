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
  checkBundle,
  inspectTeam,
  iosForm,
  register,
  release,
  releaseForm,
  review,
} from './mobile-release-setup-steps';
import { confirmed, connected } from './mobile-setup/connection';
import {
  type Draft,
  loadProgress,
  saveProgress,
} from './mobile-setup/progress';

async function complete(
  p: Project,
  message: string,
  data: FormData
): Promise<Page> {
  let failed = false;
  let pending = '';
  if (data.has('build')) {
    try {
      pending = await dispatch(p, data.has('both'));
      message += pending
        ? ' A Mobile run is in progress. No new build requested.'
        : ' Build requested.';
    } catch {
      failed = true;
      message +=
        ' Build request unconfirmed. Check Actions before retrying. Older workflows require allowing both internal jobs.';
    }
  }
  const actions =
    'https://github.com/' +
    p.repo +
    (pending ? '/actions/runs/' + pending : '/actions/workflows/mobile.yml');
  return {
    done: true,
    failed,
    data: {
      repo: p.repo,
      build: pending
        ? 'in_progress'
        : failed
          ? 'unconfirmed'
          : data.has('build')
            ? 'requested'
            : 'skipped',
      actions,
    },
    message,
    links: {
      'Check Mobile runs': actions,
      ...(data.has('build') && !failed
        ? {
            'Install TestFlight on iPhone':
              'https://apps.apple.com/app/testflight/id899247664',
            'Add internal testers':
              'https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/',
          }
        : {}),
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
  return complete(p, ' Saved signing settings found.', data);
}

export function iosTool(connect = project) {
  return connected('TestFlight', iosWorkflow, connect, {
    task: 'ios',
    ...iosAgent(connect),
  });
}
async function hasSigning(p: Project) {
  if (validate.appleBundleId(p.identity.appleBundleId)) return false;
  const names = await p.secretNames().catch((): string[] => []);
  return spec.iosSecrets.every((name) => names.includes(name));
}
async function signingDefaults(p: Project) {
  const configured = await p
    .variable('APPLE_TEAM_ID', internal)
    .catch(() => '');
  if (validate.appleTeamId(configured)) return { configured: '', issuer: '' };
  const issuer = await p.variable('ASC_ISSUER_ID', internal).catch(() => '');
  return { configured, issuer: validate.ascIssuerId(issuer) ? '' : issuer };
}
async function iosWorkflow(p: Project, draft: Draft, initial: FormData) {
  const defaults = await signingDefaults(p);
  const saved = loadProgress(p);
  const scope = field(initial, 'scope');
  const reuse =
    !scope &&
    defaults.configured &&
    !saved &&
    !draft.team &&
    (await hasSigning(p));
  if (defaults.configured) draft.team ??= defaults.configured;
  if (scope === 'reuse' || reuse)
    return {
      view: () => ({ step: 'reuse' as const, team: draft.team ?? '' }),
      submit: (data: FormData) => existing(p, data),
    };
  if (scope && scope !== 'ios')
    throw new SetupError('Select a TestFlight operation.');
  return enrollment(p, draft, { saved, ...defaults });
}
function teamSelection(data: FormData) {
  const next = { team: field(data, 'team'), bundle: field(data, 'bundle') };
  const problem =
    validate.appleTeamId(next.team) ?? validate.appleBundleId(next.bundle);
  if (problem) throw new SetupError(problem);
  return next;
}

type Team = Awaited<ReturnType<typeof inspectTeam>>;
type Progress = NonNullable<ReturnType<typeof loadProgress>>;
type Enrollment = {
  saved?: Progress | undefined;
  team?: Team | undefined;
  status?: Awaited<ReturnType<typeof checkBundle>> | undefined;
  prefix: string;
  id: string;
};

const notice = (message: string) => ({ message });

function enrollment(
  p: Project,
  draft: Draft,
  defaults: { saved: Progress | undefined; configured: string; issuer: string }
) {
  const state: Enrollment = { saved: defaults.saved, prefix: '', id: '' };
  return {
    view: () => enrollmentView(p, state, draft, defaults),
    async submit(data: FormData) {
      if (data.has('changeTeam')) {
        saveProgress(p);
        state.saved = state.team = state.status = undefined;
        state.prefix = state.id = '';
        return notice(
          'Saved progress cleared. Choose your personal team. Existing Apple registrations are unchanged.'
        );
      }
      if (!state.saved) {
        const saved = {
          ...teamSelection(data),
          issuer: '',
          step: 'Team and bundle ID entered',
        };
        saveProgress(p, saved);
        state.saved = saved;
        return { message: '' };
      }
      if (!state.team) return connectTeam(p, state, data, state.saved);
      if (!state.prefix) return verifyRegistration(p, state, data, state.team);
      if (!state.id) {
        state.id = await requireApp(p, state.team);
        checkpoint(p, state, 'App record found');
        return notice('App found. Choose how to sign your build.');
      }
      confirmSigning(data);
      const message = await release(p, state.team, state.prefix, data);
      const result = await complete(p, message, data);
      if (result.links)
        result.links['Open TestFlight builds'] =
          'https://appstoreconnect.apple.com/apps/' +
          encodeURIComponent(state.id) +
          '/testflight/ios';
      try {
        saveProgress(p);
      } catch {
        result.message +=
          ' Signing settings were saved, but the local checkpoint could not be cleared. Use saved credentials for your next build.';
      }
      return result;
    },
  };
}

function checkpoint(p: Project, state: Enrollment, step: string) {
  if (!state.saved) throw new SetupError('Choose a personal team first.');
  const saved = { ...state.saved, step };
  saveProgress(p, saved);
  state.saved = saved;
}

function enrollmentView(
  p: Project,
  state: Enrollment,
  draft: Draft,
  defaults: { configured: string; issuer: string }
) {
  const { team, saved, prefix, status, id } = state;
  if (!saved) return iosForm(p, draft);
  const issuer = saved.team === defaults.configured ? defaults.issuer : '';
  if (!team || !status)
    return {
      step: 'key' as const,
      team: saved.team,
      bundle: saved.bundle,
      issuer: draft.issuer ?? (saved.issuer || issuer),
      keyId: draft.keyId ?? '',
      checkpoint: saved.step,
    };
  if (!prefix) return review(team, status);
  return id
    ? releaseForm(p, team, id, draft)
    : { step: 'record' as const, team: team.team, bundle: team.bundle };
}

async function connectTeam(
  p: Project,
  state: Enrollment,
  data: FormData,
  saved: Progress
) {
  data.set('team', saved.team);
  data.set('bundle', saved.bundle);
  const team = await inspectTeam(p, data);
  const status = await checkBundle(team);
  const next = {
    ...saved,
    issuer: team.issuer,
    step: status.prefix ? 'Bundle ID found' : 'Apple key checked',
  };
  saveProgress(p, next);
  state.saved = next;
  state.team = team;
  state.status = status;
  return notice('Apple key verified.');
}

function needsRegistration(status: Enrollment['status']) {
  return !status?.prefix || status.missing.length > 0;
}

async function verifyRegistration(
  p: Project,
  state: Enrollment,
  data: FormData,
  team: Team
) {
  if (data.has('recheck')) {
    state.status = await checkBundle(team);
    checkpoint(
      p,
      state,
      state.status.prefix ? 'Bundle ID found' : 'Apple key checked'
    );
    return notice('Checked Apple again. No changes made.');
  }
  if (!data.has('verified'))
    throw new SetupError('Verify the account before registration.');
  let status = await checkBundle(team);
  if (needsRegistration(status)) {
    if (!needsRegistration(state.status)) {
      state.status = status;
      throw new SetupError(
        'Apple settings changed. Review the changes before registering.'
      );
    }
    await register(p, team);
    status = await checkBundle(team);
  }
  state.status = status;
  if (needsRegistration(status))
    throw new SetupError(
      'Apple has not confirmed the ID and both capabilities yet. Wait a moment, then use “Check Apple again” before retrying.'
    );
  checkpoint(p, state, 'Bundle ID and capabilities verified');
  const app = await matchingApp(p, team);
  state.prefix = status.prefix;
  state.id = app?.id ?? '';
  if (app) checkpoint(p, state, 'App record found');
  return notice(app ? 'App verified.' : 'Bundle ID verified.');
}

async function matchingApp(p: Project, team: Team) {
  const app = await findApp(team.apple, team.bundle);
  if (app && app.attributes['name'] !== p.identity.brandName)
    throw new SetupError(
      'This bundle ID belongs to an app with a different name. Check your personal team and app record before continuing.'
    );
  return app;
}

async function requireApp(p: Project, team: Team) {
  const app = await matchingApp(p, team);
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
    readOnlyScope: 'review',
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
      message: '',
      data: {
        team: t.team,
        owner: t.owner,
        evidence: t.evidence,
        bundle: t.bundle,
        registration: await checkBundle(t),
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
  if (!(await matchingApp(p, t)))
    throw new SetupError(
      'Identifier registered. Create the iOS app in https://appstoreconnect.apple.com/apps with this bundle ID before retrying.'
    );
  return complete(p, await release(p, t, prefix, data), data);
}
