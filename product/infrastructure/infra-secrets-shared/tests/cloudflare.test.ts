// @io-wall-ok timers network
import { afterEach, expect, test } from 'bun:test';
import { CLOUDFLARE_ACCOUNT_ID } from '@product/infra-secrets-shared/cf-account-id';
import { CLOUDFLARE_API_TOKEN } from '@product/infra-secrets-shared/cf-api-token';
import { cliHttp } from '@product/infra-secrets-shared/cli-io';
import { validateSecretOrError } from '@product/infra-secrets-shared/secret';
import { LOCAL_SECRETS_ENV, secretsEnv } from '@product/infra-shared/envs';

const input = {
  env: secretsEnv(LOCAL_SECRETS_ENV),
  secretValue: 'example',
  secrets: new Map([['CLOUDFLARE_API_TOKEN', 'example']]),
};
const original = cliHttp.fetch;
afterEach(() => {
  cliHttp.fetch = original;
});

function simulateProbe(path: string, response: () => Response): void {
  cliHttp.fetch = async (request, init) => {
    expect(new Headers(init?.headers).get('Authorization')).toBe(
      'Bearer example'
    );
    const url = new URL(String(request));
    if (url.pathname.endsWith(path)) return response();
    if (url.pathname.endsWith('/tokens/verify'))
      return Response.json({ result: { status: 'active' } });
    if (url.pathname.endsWith('/accounts'))
      return Response.json({ result: [{ id: 'account' }] });
    if (url.pathname.endsWith('/zones'))
      return Response.json({ result: [{ id: 'zone' }] });
    return Response.json({ result: [] });
  };
}

test.each([401, 429, 500, 503])(
  'a permission probe returning %i cannot confirm access',
  async (status) => {
    simulateProbe('/pages/projects', () => new Response(null, { status }));
    expect(await validateSecretOrError(CLOUDFLARE_API_TOKEN, input)).toContain(
      `HTTP ${status}`
    );
  }
);

test('permission probe failures cannot confirm access', async () => {
  simulateProbe('/workers/scripts', () => {
    throw new Error('disconnected');
  });
  expect(await validateSecretOrError(CLOUDFLARE_API_TOKEN, input)).toContain(
    'unreachable'
  );
});

test('a missing optional WAF entrypoint does not imply a permission denial', async () => {
  simulateProbe(
    '/http_request_firewall_custom/entrypoint',
    () => new Response(null, { status: 404 })
  );
  expect(await validateSecretOrError(CLOUDFLARE_API_TOKEN, input)).toBeNull();
});

test('permission denial identifies the missing scope', async () => {
  simulateProbe('/pages/projects', () => new Response(null, { status: 403 }));
  expect(await validateSecretOrError(CLOUDFLARE_API_TOKEN, input)).toContain(
    'Pages Edit'
  );
});

test('account verification reports a network failure when a token is available', async () => {
  const id = 'a'.repeat(32);
  simulateProbe(id, () => {
    throw new Error('disconnected');
  });
  expect(
    await validateSecretOrError(CLOUDFLARE_ACCOUNT_ID, {
      ...input,
      secretValue: id,
    })
  ).toContain('unreachable');
});

test.each([
  ['/accounts', { result: [{ id: '' }] }],
  ['/zones', { success: false }],
  ['/zones', { result: [{}] }],
  ['/zones', { result: [{ id: '  ' }] }],
  ['/zones', { result: null }],
] as const)(
  'an invalid %s response is not evidence of access',
  async (path, body) => {
    simulateProbe(path, () => Response.json(body));
    expect(await validateSecretOrError(CLOUDFLARE_API_TOKEN, input)).toContain(
      'Cloudflare API returned'
    );
  }
);

test('a valid empty zone list still verifies account permissions', async () => {
  simulateProbe('/zones', () => Response.json({ result: [] }));
  expect(await validateSecretOrError(CLOUDFLARE_API_TOKEN, input)).toBeNull();
});

test('no account access is distinguished from a malformed response', async () => {
  simulateProbe('/accounts', () => Response.json({ result: [] }));
  expect(await validateSecretOrError(CLOUDFLARE_API_TOKEN, input)).toContain(
    'no accessible accounts'
  );
});

test('a missing required permission target cannot confirm access', async () => {
  simulateProbe('/workers/scripts', () => new Response(null, { status: 404 }));
  expect(await validateSecretOrError(CLOUDFLARE_API_TOKEN, input)).toContain(
    'HTTP 404'
  );
});
