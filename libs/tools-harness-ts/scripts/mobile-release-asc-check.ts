// @io-wall-ok network clock timers
import { createPrivateKey, sign, X509Certificate } from 'node:crypto';
import { SetupError } from '@pkgs/os-server-ts/tool-form';

type Resource = {
  readonly id: string;
  readonly attributes: Record<string, unknown>;
};

function resource(value: unknown): Resource {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !value.id ||
    !('attributes' in value) ||
    !value.attributes ||
    typeof value.attributes !== 'object'
  ) {
    throw new Error('Unexpected App Store Connect resource');
  }
  return {
    id: value.id,
    attributes: Object.fromEntries(Object.entries(value.attributes)),
  };
}

function bearerToken(
  key: ReturnType<typeof createPrivateKey>,
  keyId: string,
  issuerId: string
) {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload =
    encode({ alg: 'ES256', kid: keyId, typ: 'JWT' }) +
    '.' +
    encode({
      iss: issuerId,
      iat: now,
      exp: now + 300,
      aud: 'appstoreconnect-v1',
    });
  const signature = sign('sha256', Buffer.from(payload), {
    key,
    dsaEncoding: 'ieee-p1363',
  });
  return 'Bearer ' + payload + '.' + signature.toString('base64url');
}

function teamKey(pem: Buffer) {
  let key: ReturnType<typeof createPrivateKey>;
  try {
    key = createPrivateKey(pem);
  } catch {
    throw new SetupError(
      'Cannot read the private key. Select the original AuthKey .p8 file downloaded from Team Keys.'
    );
  }
  if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new SetupError('Expected an App Store Connect ES256 .p8 key');
  }
  return key;
}

function operation(path: string, write: boolean) {
  if (path.endsWith('/bundleIdCapabilities'))
    return 'checking bundle capabilities';
  if (path === 'bundleIdCapabilities') return 'enabling a bundle capability';
  if (path === 'bundleIds') return 'registering the bundle ID';
  if (path.startsWith('bundleIds?')) return 'looking up the bundle ID';
  return write ? 'saving changes' : 'reading account settings';
}

export function appleClient(
  keyId: string,
  issuerId: string,
  pem: Buffer,
  request = fetch
) {
  const key = teamKey(pem);
  async function call(path: string, data?: object): Promise<unknown> {
    const response = await request(
      'https://api.appstoreconnect.apple.com/v1/' + path,
      {
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: bearerToken(key, keyId, issuerId),
          'Content-Type': 'application/json',
        },
        ...(data ? { method: 'POST', body: JSON.stringify({ data }) } : {}),
      }
    );
    if (!response.ok) {
      const hint =
        response.status === 401
          ? 'Check the Key ID, Issuer ID, .p8 and system clock.'
          : response.status === 403
            ? 'Check team key permissions and Apple agreements.'
            : 'Check the current settings in Apple Developer before retrying.';
      throw new SetupError(
        `App Store Connect returned HTTP ${response.status} while ${operation(path, Boolean(data))}. ${hint}`
      );
    }
    if (response.status === 204) return;
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object' || !('data' in body))
      throw new Error('Invalid Apple response');
    return body.data;
  }
  return {
    async list(path: string) {
      const rows = await call(path);
      if (!Array.isArray(rows))
        throw new Error('Expected an Apple resource list');
      return rows.map(resource);
    },
    async addTester(groupId: string, testerId: string) {
      await call(
        'betaGroups/' +
          encodeURIComponent(groupId) +
          '/relationships/betaTesters',
        [{ type: 'betaTesters', id: testerId }]
      );
    },
    async create(type: string, attributes: object, relationships?: object) {
      return resource(await call(type, { type, attributes, relationships }));
    },
  };
}

export type AppleClient = ReturnType<typeof appleClient>;

export async function confirmAppleTeam(
  apple: AppleClient,
  teamId: string,
  approve: (question: string) => Promise<boolean>
) {
  const [certificate] = await apple.list('certificates?limit=1');
  if (certificate) {
    const content = certificate.attributes['certificateContent'];
    if (typeof content !== 'string')
      throw new Error('Apple did not return certificate content.');
    const cert = new X509Certificate(Buffer.from(content, 'base64'));
    if (cert.subject.match(/^OU=([A-Z0-9]{10})$/m)?.[1] !== teamId)
      throw new SetupError(
        'API key certificate does not match the selected Team ID. Check the team in both Apple portals.'
      );
  }
  const apps = await apple.list('apps?limit=5&fields[apps]=bundleId');
  const sample = apps.map((app) => app.attributes['bundleId']).join(', ');
  const evidence = certificate
    ? 'Certificate matches Team ID ' + teamId + '.'
    : 'No certificate yet. Cannot independently verify Team ID ' + teamId + '.';
  if (
    !(await approve(
      evidence +
        ' ' +
        (sample ? 'Visible apps include ' + sample + '.' : 'No apps visible.') +
        ' Confirm the key belongs to the intended team?'
    ))
  )
    throw new Error('Stopped before making Apple changes.');
}

export async function findApp(apple: AppleClient, bundleId: string) {
  const apps = await apple.list(
    'apps?filter[bundleId]=' + encodeURIComponent(bundleId)
  );
  if (!apps.length) return undefined;
  if (apps.length !== 1 || apps[0]?.attributes['bundleId'] !== bundleId) {
    throw new Error('Unexpected Apple app for this bundle ID');
  }
  return apps[0];
}

export function bundleCapabilities(apple: AppleClient, id: string) {
  return apple.list(
    'bundleIds/' + encodeURIComponent(id) + '/bundleIdCapabilities'
  );
}

export async function configureIdentifier(
  apple: AppleClient,
  bundleId: string,
  name: string,
  approve: (question: string) => Promise<boolean>
) {
  const ids = await apple.list(
    'bundleIds?filter[identifier]=' + encodeURIComponent(bundleId)
  );
  let identifier = ids.find(
    (item) => item.attributes['identifier'] === bundleId
  );
  if (!identifier) {
    if (
      !(await approve(`Register ${bundleId} for ${name} on this Apple team?`))
    ) {
      throw new Error(
        'Register the identifier at https://developer.apple.com/account/resources/identifiers/list and rerun.'
      );
    }
    identifier = await apple.create('bundleIds', {
      identifier: bundleId,
      name,
      platform: 'IOS',
    });
  }
  const capabilities = await bundleCapabilities(apple, identifier.id);
  const missing = ['ASSOCIATED_DOMAINS', 'IN_APP_PURCHASE'].filter(
    (capability) =>
      !capabilities.some(
        (item) => item.attributes['capabilityType'] === capability
      )
  );
  if (
    missing.length &&
    !(await approve(
      'Enable ' + missing.join(' and ') + ' on ' + bundleId + '?'
    ))
  ) {
    throw new Error(
      'Enable the capabilities in Apple Developer before continuing.'
    );
  }
  for (const capabilityType of missing) {
    await apple.create(
      'bundleIdCapabilities',
      { capabilityType },
      { bundleId: { data: { type: 'bundleIds', id: identifier.id } } }
    );
  }
  const prefix = identifier.attributes['seedId'];
  if (typeof prefix !== 'string' || !/^[A-Z0-9]{10}$/.test(prefix))
    throw new Error('Apple did not return a valid App ID prefix.');
  return prefix;
}
