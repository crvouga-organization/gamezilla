import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
import {
  MOBILE_RELEASE_SPEC as spec,
  MOBILE_VALIDATORS as validate,
} from '../mobile-release-config';
import { type Project, project } from '../mobile-release-setup-io';
import { confirmed, connected } from './connection';
export function linksTool(connect = project) {
  return connected(
    'App links',
    (p) => ({
      view: () =>
        '<p>In <a href="https://play.google.com/console" target="_blank">Play Console → App integrity</a> find the app signing SHA-256 fingerprints.</p><label>Comma-separated fingerprints<input name="fingerprint" required></label><p>Update PLAY_APP_SIGNING_CERTIFICATES in production.</p>' +
        '<label><input type="checkbox" name="save" required>Replace production fingerprints</label><button>Save fingerprints</button>',
      async submit(data) {
        confirmed(data);
        return fingerprints(p, data);
      },
    }),
    connect,
    {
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
