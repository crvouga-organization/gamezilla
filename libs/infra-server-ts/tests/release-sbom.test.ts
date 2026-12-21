import { expect, test } from 'bun:test';
import { fieldOf } from '@libs/infra-server-ts/wire-shape';
import { releaseSbom } from '@libs/infra-server-ts/worker-deploy';

const UUID_URN =
  /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// regression: release-sbom-cyclonedx-serial-number
test('release SBOM emits a deterministic CycloneDX serialNumber accepted by actions/attest', () => {
  const local = ['@scope/local@workspace:libs/local'];
  const dependency = [
    'pkg@1.0.0',
    '',
    {},
    `sha512-${Buffer.alloc(64, 1).toString('base64')}`,
  ];
  const lock = JSON.stringify({ packages: { z: local, a: dependency } });
  const sbom = releaseSbom(lock);
  expect(sbom).toBe(releaseSbom(lock));

  const parsed: unknown = JSON.parse(sbom);
  const serialNumber = fieldOf(parsed, 'serialNumber');
  expect(serialNumber).toMatch(UUID_URN);
  expect(parsed).toMatchObject({
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber,
    version: 1,
  });

  const updatedLock = JSON.stringify({
    packages: {
      z: local,
      a: [
        'pkg@1.0.1',
        '',
        {},
        `sha512-${Buffer.alloc(64, 2).toString('base64')}`,
      ],
    },
  });
  const updatedSerial = fieldOf(
    JSON.parse(releaseSbom(updatedLock)),
    'serialNumber'
  );
  expect(updatedSerial).toMatch(UUID_URN);
  expect(updatedSerial).not.toBe(serialNumber);
});
