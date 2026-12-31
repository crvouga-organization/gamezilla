import { expect, test } from 'bun:test';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { lichessExport } from '../src/lichess-export';

const origin = 'https://app.example';
const env = { DEPLOYMENT_PROTECTION: 'production', API_URL: origin };
const request = (name: string, from = origin) =>
  new Request(origin + '/api/lichess-export?user=' + encodeURIComponent(name), {
    method: 'POST',
    headers: {
      origin: from,
      authorization: 'not-for-upstream',
      cookie: 'private',
    },
  });
test('one fixed anonymous download, no account headers, scoring logic or game processing', async () => {
  const source = new Response('fixture');
  let calls = 0;
  const result = await lichessExport(
    request('River'),
    env,
    async (url, init) => {
      calls++;
      expect(String(url)).toBe(
        'https://lichess.org/api/games/user/River?pgnInJson=true&evals=false&opening=false&clocks=false'
      );
      expect(init?.headers).toEqual({
        Accept: 'application/x-ndjson',
        'User-Agent': PRODUCT_NAME,
      });
      expect(init?.redirect).toBe('manual');
      return source;
    }
  );
  expect(result.body).toBe(source.body);
  expect(await result.text()).toBe('fixture');
  expect(calls).toBe(1);
});
test('only an allowed app origin and a valid username reach the export', async () => {
  const denied = async (): Promise<Response> => {
    throw new Error('unexpected network');
  };
  expect(
    (
      await lichessExport(
        request('River', 'https://untrusted.example'),
        env,
        denied
      )
    ).status
  ).toBe(403);
  expect((await lichessExport(request('../api'), env, denied)).status).toBe(
    400
  );
});

test('the device can read the upstream pause without exposing upstream headers or error bodies', async () => {
  const result = await lichessExport(
    request('River'),
    env,
    async () =>
      new Response('limited', {
        status: 429,
        headers: { 'Retry-After': '120', 'Set-Cookie': 'ignore' },
      })
  );
  expect(result.status).toBe(429);
  expect(result.headers.get('Retry-After')).toBe('120');
  expect(result.headers.get('Access-Control-Expose-Headers')).toContain(
    'Retry-After'
  );
  expect(result.headers.get('Set-Cookie')).toBeNull();
  expect(result.body).toBeNull();
});

test('a redirect from the export is a failed download, never followed', async () => {
  let calls = 0;
  const result = await lichessExport(request('River'), env, async () => {
    calls++;
    return new Response(null, {
      status: 302,
      headers: { Location: 'https://elsewhere.example' },
    });
  });
  expect(result.status).toBe(502);
  expect(result.headers.get('Location')).toBeNull();
  expect(calls).toBe(1);
});
