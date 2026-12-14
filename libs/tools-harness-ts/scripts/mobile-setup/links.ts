import { escape, field, SetupError } from '@pkgs/os-server-ts/tool-form';
import {
  MOBILE_RELEASE_SPEC as spec,
  MOBILE_VALIDATORS as validate,
} from '../mobile-release-config';
import { type Project, project } from '../mobile-release-setup-io';
import { confirmed, connected } from './connection';
export function linksTool(connect = project) {
  return connected(
    'App links',
    (p, draft) => ({
      view: () =>
        `<h3>1. Find the Play signing certificate</h3>
        <p>Use <a target="_blank" href="https://support.google.com/googleplay/android-developer/answer/16641489">Google’s SHA-256 instructions</a>. Open <a target="_blank" href="https://play.google.com/console/">Play Console</a>. Search for <code>${escape(p.identity.androidPackageId)}</code>, then go to Test and release → App integrity → App signing.</p>
        <h3>2. Copy the SHA-256 fingerprint</h3><p>Under <strong>App signing key certificate</strong>, copy the SHA-256 certificate fingerprint. Skip the upload key section.</p>
        <label>SHA-256 fingerprint<input name="fingerprint" value="${escape(draft.fingerprint ?? '')}" pattern="(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2}(?:, *(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2})*" title="Enter 32 colon-separated hex bytes per fingerprint" required placeholder="AA:BB:…" spellcheck="false"></label><small>For multiple certificates, separate fingerprints with commas.</small>
        <label><input type="checkbox" name="save" required>Replace PLAY_APP_SIGNING_CERTIFICATES in production</label><button>Save fingerprints</button>`,
      async submit(data) {
        confirmed(data);
        return fingerprints(p, data);
      },
    }),
    connect,
    {
      task: 'links',
      execute: async (data) =>
        fingerprints(await connect(field(data, 'github')), data),
      inputs: { fingerprint: 'string' },
      required: ['fingerprint'],
      writes: 'Replace production Play signing fingerprints.',
      notes:
        'Comma-separated SHA-256 fingerprints, each 32 colon-separated hex bytes.',
    }
  );
}
async function fingerprints(p: Project, data: FormData) {
  const fp = field(data, 'fingerprint');
  if (validate.sha256Fingerprint(fp))
    throw new SetupError(
      'Expected 32 colon-separated hex bytes per fingerprint.'
    );
  await p.save('PLAY_APP_SIGNING_CERTIFICATES', fp, spec.envs.webProduction);
  return {
    done: true,
    data: { updated: 'PLAY_APP_SIGNING_CERTIFICATES' },
    html: '<p>Production app links updated.</p>',
  };
}
