import {
  type AgentTool,
  field,
  SetupError,
} from '@platform/os-server/tool-form';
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
async function connected(p: Project) {
  const identity = site(p);
  const { domain } = identity;
  const draft = drafts(p, 'ads');
  let saved = await snapshot(p);
  let values: Values = { ...saved, ...draft.values };
  let changes: ReturnType<typeof plan> | undefined;
  const view = () => adsView(p, values, saved, changes);
  function pause(data: FormData) {
    changes = undefined;
    const updated = collect(data, values);
    validateIds(updated);
    values = updated;
    persist(draft, values, saved);
  }
  async function submit(data: FormData) {
    if (data.has('resume') || data.has('reload')) {
      saved = await snapshot(p);
      if (data.has('reload')) draft.clear();
      values = { ...saved, ...draft.values };
      changes = undefined;
      return {
        content: data.has('reload')
          ? 'Loaded GitHub settings and discarded the draft.'
          : 'Reloaded GitHub and restored your draft. Review the remaining changes.',
      };
    }
    if (data.has('edit')) {
      changes = undefined;
      return { content: '' };
    }
    if (data.has('save')) {
      if (!changes?.length || !data.has('confirmed'))
        throw new SetupError('Review and confirm the listed changes first.');
      await verifyActivation(domain, saved, values);
      changes = undefined;
      saved = await apply(p, saved, values);
      draft.clear();
      return {
        content:
          'Saved and verified on GitHub. No deployment started. Continue below or return to Tools.',
      };
    }
    pause(data);
    const result = await preview(p, data, values, saved);
    values = result.next;
    changes = result.changes;
    return { content: result.content };
  }
  return {
    submit,
    pause,
    view,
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

function persist(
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

function adsView(
  p: Project,
  values: Values,
  saved: Values,
  changes: ReturnType<typeof plan> | undefined
) {
  return {
    task: 'google-ads' as const,
    ...site(p),
    repo: p.repo,
    values,
    enabled: saved[flag] === 'true',
    ...(changes ? { changes } : {}),
  };
}

async function preview(
  p: Project,
  data: FormData,
  values: Values,
  saved: Values
) {
  const next = { ...values, [flag]: saved[flag] ?? '' };
  approval(data, saved, next);
  const result = plan(saved, next);
  await unchanged(p, saved);
  return {
    next,
    changes: result.length ? result : undefined,
    content: result.length
      ? 'Review these changes before saving.'
      : 'No changes needed. GitHub already matches these IDs.',
  };
}
