import {
  type AgentTool,
  field,
  SetupError,
} from '@pkgs/os-server-ts/tool-form';
import {
  apply,
  flag,
  ids,
  inspect,
  plan,
  snapshot,
  unchanged,
  type Values,
  validateIds,
} from './google-ads-state';
import { type Project, project } from './mobile-release-setup-io';
import { drafts } from './mobile-setup/progress';

function collect(form: FormData, previous: Values) {
  const values = { ...previous };
  for (const name of ids)
    if (form.has(name)) {
      const value = field(form, name);
      values[name] =
        name === 'ADSENSE_CLIENT_ID' && value.startsWith('pub-')
          ? 'ca-' + value
          : value;
    }
  validateIds(values);
  return values;
}
function approval(data: FormData, current: Values, next: Values) {
  const mode = field(data, 'mode');
  if (mode === 'disable') next[flag] = 'false';
  if (mode === 'enable') next[flag] = 'true';
  const changing = next['ADSENSE_CLIENT_ID'] !== current['ADSENSE_CLIENT_ID'];
  if (next[flag] === 'true' && (current[flag] !== 'true' || changing)) {
    if (changing)
      throw new SetupError(
        'Save and publish the publisher ID with H5 off first. Then verify ads.txt.'
      );
    if (!data.has('approved'))
      throw new SetupError(
        'Confirm H5 approval, consent and test checks or keep H5 disabled.'
      );
  }
}
async function describe(p: Project, saved: Values) {
  const result = await inspect(p.identity.domain, saved);
  const missing = ids.filter((key) => !saved[key]);
  const failed =
    missing.length > 0 ||
    saved[flag] !== 'true' ||
    Object.values(result).some((value) => value !== 'OK');
  const status = [
    failed
      ? 'SETUP INCOMPLETE'
      : 'Public checks passed. Confirm delivery with Google.',
    ...(missing.length ? ['Missing IDs · ' + missing.join(', ')] : []),
    'AdSense · ads.txt — ' + result.web,
    'AdMob · app-ads.txt — ' + result.apps,
    'Reward API — ' + result.ready,
    'H5 configuration — ' + (saved[flag] === 'true' ? 'enabled' : 'off'),
    'HTTP 404 means missing. HTTP 503 means unavailable.',
  ].join('\n');
  return { failed, status };
}
function site(p: Project) {
  const {
    brandName: brand,
    domain,
    androidPackageId: android,
    appleBundleId: ios,
  } = p.identity;
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(domain))
    throw new SetupError('Invalid production domain in PRODUCT_IDENTITY_JSON.');
  return { brand, domain, android, ios };
}
async function verifyActivation(domain: string, saved: Values, values: Values) {
  if (
    values[flag] === 'true' &&
    saved[flag] !== 'true' &&
    (await inspect(domain, saved)).web !== 'OK'
  )
    throw new SetupError(
      'H5 blocked. Publish the matching ads.txt record first.'
    );
}
function saveDraft(
  draft: ReturnType<typeof drafts>,
  values: Values,
  saved: Values
) {
  const fields = new FormData();
  for (const key of ids)
    if (values[key] && values[key] !== saved[key])
      fields.set(key, values[key] ?? '');
  draft.clear();
  if (!fields.keys().next().done) draft.save(fields);
}

async function saveChanges(p: Project, saved: Values, values: Values) {
  await verifyActivation(p.identity.domain, saved, values);
  return apply(p, saved, values);
}
function adsView(
  identity: ReturnType<typeof site> & { repo: string },
  values: Values,
  saved: Values,
  changes: ReturnType<typeof plan> | undefined
) {
  return {
    task: 'google-ads' as const,
    ...identity,
    values,
    enabled: saved[flag] === 'true',
    ...(changes ? { changes } : {}),
  };
}
function reloadDraft(
  draft: ReturnType<typeof drafts>,
  saved: Values,
  resume: boolean
) {
  if (!resume) draft.clear();
  return {
    values: resume ? { ...saved, ...draft.values } : { ...saved },
    content: resume
      ? 'Reloaded GitHub and restored your draft. Review the remaining changes.'
      : 'Loaded GitHub settings and discarded the draft.',
  };
}

function requireConfirmation(
  data: FormData,
  changes: ReturnType<typeof plan> | undefined
) {
  if (!changes?.length || !data.has('confirmed'))
    throw new SetupError('Review and confirm the listed changes first.');
}

async function connected(p: Project) {
  const identity = { ...site(p), repo: p.repo };
  const draft = drafts(p, 'ads');
  let saved = await snapshot(p);
  let values: Values = { ...saved, ...draft.values };
  let changes: ReturnType<typeof plan> | undefined;
  function pause(data: FormData) {
    changes = undefined;
    values = collect(data, values);
    saveDraft(draft, values, saved);
  }
  async function submit(data: FormData) {
    const resume = data.has('resume');
    if (resume || data.has('reload')) {
      saved = await snapshot(p);
      const restored = reloadDraft(draft, saved, resume);
      values = restored.values;
      changes = undefined;
      return { content: restored.content };
    }
    if (data.has('edit')) {
      changes = undefined;
      return { content: '' };
    }
    if (data.has('save')) {
      requireConfirmation(data, changes);
      changes = undefined;
      saved = await saveChanges(p, saved, values);
      draft.clear();
      return {
        content:
          'Saved and verified on GitHub. No deployment started. Continue below or return to Tools.',
      };
    }
    pause(data);
    const next = { ...values, [flag]: saved[flag] ?? '' };
    approval(data, saved, next);
    const result = plan(saved, next);
    await unchanged(p, saved);
    values = next;
    changes = result.length ? result : undefined;
    return {
      content: result.length
        ? 'Review these changes before saving.'
        : 'No changes needed. GitHub already matches these IDs.',
    };
  }
  return {
    submit,
    pause,
    view: () => adsView(identity, values, saved, changes),
    liveStatus: async () => (await describe(p, saved)).status,
  };
}

export function googleAdsTool(connect = project): AgentTool {
  let state: Awaited<ReturnType<typeof connected>> | undefined;
  return {
    title: 'Google ads',
    agent: {
      inputs: {},
      notes: 'Read-only check. Use the Tools form to review and save IDs.',
      execute: async () => {
        const p = await connect('');
        site(p);
        const saved = await snapshot(p);
        plan(saved, saved);
        const { failed, status } = await describe(p, saved);
        return {
          done: true,
          content: '',
          failed,
          data: { repo: p.repo, status },
        };
      },
    },
    get liveStatus() {
      return state?.liveStatus;
    },
    view: () =>
      state?.view() ?? {
        task: 'execute',
        label: 'Load Google ads settings from GitHub',
      },
    pause: (data) => state?.pause(data),
    async submit(data) {
      if (state) return state.submit(data);
      state = await connected(await connect(''));
      return {
        content:
          'Connected. Check the IDs below. Only the final confirmation changes GitHub.',
      };
    },
  };
}
