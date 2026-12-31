import { field, type Page, SetupError } from '@platform/os-server/tool-form';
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
  keyForm,
  recordForm,
  register,
  release,
  releaseForm,
  review,
} from './mobile-release-setup-steps';
import {
  attachmentInfo,
  clearUploads,
  updateAttachment,
} from './mobile-setup/attachment';
import { confirmed, connected } from './mobile-setup/connection';
import {
  type Draft,
  loadProgress,
  saveProgress,
} from './mobile-setup/progress';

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
      actions:
        'https://github.com/' + p.repo + '/actions/workflows/deploy-mobile.yml',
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
    (p, draft, initial) => {
      const scope = field(initial, 'scope');
      if (scope === 'reuse')
        return {
          view: () => ({ task: 'reuse-signing', team: draft.team ?? '' }),
          submit: (data) => existing(p, data),
        };
      if (scope !== 'ios')
        throw new SetupError('Select a TestFlight operation.');
      return enrollment(p, draft);
    },
    connect,
    {
      task: 'ios',
      ...iosAgent(connect),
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

type Team = Awaited<ReturnType<typeof inspectTeam>>;
type Progress = NonNullable<ReturnType<typeof loadProgress>>;
type Enrollment = {
  saved?: Progress | undefined;
  team?: Team | undefined;
  status?: Awaited<ReturnType<typeof checkBundle>> | undefined;
  prefix: string;
  id: string;
};

const notice = (message: string) => ({
  content: { task: 'notice', message } as const,
});

function enrollment(p: Project, draft: Draft) {
  const state: Enrollment = { saved: loadProgress(p), prefix: '', id: '' };
  function attachment() {
    if (!state.saved || (state.team && !state.id)) return;
    const step = state.id ? ('sign' as const) : ('key' as const);
    return { ...state.saved, step };
  }
  async function pause(data: FormData) {
    const file = attachment();
    if (file) await updateAttachment(p, file, data);
  }
  return {
    pause,
    view: () => {
      const file = attachment();
      const view = enrollmentView(p, state, draft);
      return file ? { ...view, ...attachmentInfo(p, file) } : view;
    },
    async submit(data: FormData) {
      if (data.has('changeTeam')) {
        if (state.saved) clearUploads(p, { ...state.saved, step: 'key' });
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
        return notice('Team ID format checked. Next, connect your Apple key.');
      }
      await pause(data);
      if (data.has('_removeFile'))
        return notice('File removed from this host.');
      if (!state.team) return connectTeam(p, state, data, state.saved);
      if (!state.prefix) return verifyRegistration(p, state, data, state.team);
      if (!state.id) {
        state.id = await requireApp(p, state.team);
        checkpoint(p, state, 'App record found');
        return notice('App found. Choose how to sign your build.');
      }
      confirmSigning(data);
      const signing = await release(p, state.team, state.prefix, data);
      const result = await complete(p, signing, data);
      clearCompleted(p, state.saved, result);
      return result;
    },
  };
}

function clearCompleted(p: Project, saved: Progress, result: Page) {
  try {
    clearUploads(p, { ...saved, step: 'sign' });
    saveProgress(p);
  } catch {
    result.warnings = [
      'Signing settings were saved. Check folder permissions and remove the remaining draft on this host.',
    ];
  }
}

function checkpoint(p: Project, state: Enrollment, step: string) {
  if (!state.saved) throw new SetupError('Choose a personal team first.');
  const saved = { ...state.saved, step };
  saveProgress(p, saved);
  state.saved = saved;
}

function enrollmentView(p: Project, state: Enrollment, draft: Draft) {
  const { team, saved, prefix, status, id } = state;
  if (!saved) return iosForm(p, draft);
  const checkpoint = { step: saved.step, bundle: saved.bundle };
  const request =
    !team || !status
      ? keyForm(p, saved.team, draft.issuer ?? saved.issuer, draft.keyId)
      : !prefix
        ? review(p, team, status)
        : id
          ? releaseForm(p, team, id, draft)
          : recordForm(p, team);
  return { ...request, checkpoint };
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
  return notice(
    'Apple accepted the key. Review the account below before making changes.'
  );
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
    return notice(
      'Checked Apple again. No changes were made. Review the result below.'
    );
  }
  if (!data.has('verified'))
    throw new SetupError('Verify the account before registration.');
  if (needsRegistration(state.status)) await register(p, team);
  const status = await checkBundle(team);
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
  return notice(
    app
      ? 'Bundle ID verified and app found. Continue to signing.'
      : 'Bundle ID verified. Create the separate app record in App Store Connect.'
  );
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
      content: '',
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
