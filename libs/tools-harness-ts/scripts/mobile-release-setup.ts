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
  checkBundle,
  inspectTeam,
  iosForm,
  keyForm,
  personalTeam,
  recordForm,
  register,
  release,
  releaseForm,
  review,
} from './mobile-release-setup-steps';
import { confirmed, connected, save } from './mobile-setup/connection';
import {
  type Draft,
  loadProgress,
  saveProgress,
} from './mobile-setup/progress';

const build =
  '<label><input type="checkbox" name="build">Start an internal TestFlight build from main</label><details><summary>Older workflows only</summary><label><input type="checkbox" name="both">Allow Android distribution too if main cannot build iOS alone</label></details>';
const install =
  '<h3>Install on your iPhone</h3><ol><li>Wait for the Mobile workflow to finish and for Apple to process the build.</li><li>Under TestFlight → Internal Testing, make sure your group has the build and your email. <a target="_blank" href="https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/">How to add a build and testers</a></li><li>Install <a target="_blank" href="https://apps.apple.com/app/testflight/id899247664">TestFlight on iPhone</a>. Open the invitation on your phone, accept it and tap Install.</li></ol>';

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
      (data.has('build') && !failed
        ? install
        : '<p>Check the workflow before starting a new build.</p>'),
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
    (p, draft, initial) => {
      const scope = field(initial, 'scope');
      if (scope === 'reuse')
        return {
          view: () =>
            personalTeam(draft.team) +
            build +
            '<button>Verify settings and continue</button>',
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
      options:
        '<fieldset><legend>What do you need?</legend><label><input type="radio" name="scope" value="ios" checked>Set up TestFlight, resume saved progress or change signing</label><label><input type="radio" name="scope" value="reuse">Start another build with saved credentials</label></fieldset>',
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
  html: '<p role="status">' + escape(message) + '</p>',
});

function enrollment(p: Project, draft: Draft) {
  const state: Enrollment = { saved: loadProgress(p), prefix: '', id: '' };
  return {
    view: () => enrollmentView(p, state, draft),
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
        return notice('Team ID format checked. Next, connect your Apple key.');
      }
      if (!state.team) return connectTeam(p, state, data, state.saved);
      if (!state.prefix) return verifyRegistration(p, state, data, state.team);
      if (!state.id) {
        state.id = await requireApp(p, state.team);
        checkpoint(p, state, 'App record found');
        return notice('App found. Choose how to sign your build.');
      }
      confirmSigning(data);
      const html = await release(p, state.team, state.prefix, data);
      const result = await complete(p, html, data);
      try {
        saveProgress(p);
      } catch {
        result.html +=
          '<p role="alert">Signing settings were saved, but the local checkpoint could not be cleared. Use saved credentials for your next build.</p>';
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

function enrollmentView(p: Project, state: Enrollment, draft: Draft) {
  const { team, saved, prefix, status, id } = state;
  const step = [saved, team, prefix, id].filter(Boolean).length + 1;
  const meter = `<small>Step ${step} of 5</small><progress aria-label="TestFlight setup" value="${step}" max="5"></progress>`;
  if (!saved) return meter + iosForm(p, draft);
  const progress =
    meter +
    `<p><strong>Saved on this host</strong> · ${escape(saved.step)} · <code>${escape(saved.bundle)}</code></p>`;
  if (!team || !status)
    return (
      progress +
      keyForm(p, saved.team, draft.issuer ?? saved.issuer, draft.keyId)
    );
  if (!prefix) return progress + review(p, team, status);
  const next = id
    ? releaseForm(p, team, id, draft) + build + save
    : recordForm(p, team);
  return (
    progress +
    next +
    '<button name="changeTeam" value="yes" formnovalidate>Change team and clear saved progress</button>'
  );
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
      html: '',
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
