import { field, SetupError } from '@platform/os-server/tool-form';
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
      view: () => ({
        task: 'app-links',
        packageId: p.identity.androidPackageId,
        fingerprint: draft.fingerprint ?? '',
      }),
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
    content: 'Production app links updated.',
  };
}
