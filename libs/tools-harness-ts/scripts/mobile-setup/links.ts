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
    async (p, draft) => {
      const current = await currentFingerprint(p);
      if (current && !validate.sha256Fingerprint(current))
        draft.fingerprint ??= current;
      return {
        view: () => ({
          step: 'links',
          packageId: p.identity.androidPackageId,
          fingerprint: draft.fingerprint ?? '',
        }),
        async submit(data) {
          confirmed(data);
          return fingerprints(p, data, current);
        },
      };
    },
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
function currentFingerprint(p: Project) {
  return p
    .variable('PLAY_APP_SIGNING_CERTIFICATES', spec.envs.webProduction)
    .catch(() => '');
}
async function fingerprints(p: Project, data: FormData, previous?: string) {
  const fp = field(data, 'fingerprint');
  if (validate.sha256Fingerprint(fp))
    throw new SetupError(
      'Expected 32 colon-separated hex bytes per fingerprint.'
    );
  const current = await currentFingerprint(p);
  if (current === fp)
    return {
      done: true,
      data: { unchanged: 'PLAY_APP_SIGNING_CERTIFICATES' },
      message: 'Production fingerprints already match.',
    };
  if (previous !== undefined && current !== previous)
    throw new SetupError(
      'Production fingerprints changed. Reconnect to review them.'
    );
  await p.save('PLAY_APP_SIGNING_CERTIFICATES', fp, spec.envs.webProduction);
  return {
    done: true,
    data: { updated: 'PLAY_APP_SIGNING_CERTIFICATES' },
    message: 'Production app links updated.',
  };
}
