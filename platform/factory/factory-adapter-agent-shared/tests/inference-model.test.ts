import { expect, test } from 'bun:test';
import { InvalidProposal } from '@platform/factory-shared/invalid-proposal';
import { Unavailable } from '@platform/factory-shared/unavailable';
import { InferenceBusy, inference } from '../src/inference-model';

const settings = {
  protocol: 'ollama',
  endpoint: 'https://example.test/chat',
  model: 'local',
  token: undefined,
};
function offline(): never {
  throw new Error('unexpected effect');
}

test('invalid model providers fail closed without a fallback', () => {
  expect(() =>
    inference({ ...settings, protocol: 'unknown' }, offline)
  ).toThrow('protocol');
  expect(() =>
    inference({ ...settings, endpoint: undefined }, offline)
  ).toThrow('Missing');
  for (const target of [
    'http://example.test/chat',
    'https://user:secret@example.test/chat',
    'https://example.test/chat?key=secret',
  ])
    expect(() => inference({ ...settings, endpoint: target }, offline)).toThrow(
      'HTTPS'
    );
});

test('a model outage keeps the work queued, a refusal sends it to triage and a strange reply fails the run', async () => {
  const ask = (reply: () => Response) =>
    inference(settings, async () => reply())([]);
  await expect(
    ask(() => new Response(null, { status: 429 }))
  ).rejects.toBeInstanceOf(InferenceBusy);
  for (const status of [408, 429, 500, 503])
    await expect(
      ask(() => new Response(null, { status }))
    ).rejects.toBeInstanceOf(Unavailable);
  for (const status of [400, 413])
    await expect(
      ask(() => new Response(null, { status }))
    ).rejects.toBeInstanceOf(InvalidProposal);
  for (const content of ['', null])
    expect(await ask(() => Response.json({ message: { content } }))).toBe('');
  for (const reply of [{}, { message: null }, { message: { content: 1 } }])
    await expect(ask(() => Response.json(reply))).rejects.toThrow('shape');
  await expect(ask(() => new Response(null, { status: 401 }))).rejects.toThrow(
    'HTTP 401'
  );
});

for (const protocol of ['chat-completions', 'ollama']) {
  test(`the ${protocol} protocol sends one bounded request`, async () => {
    const ask = inference({ ...settings, protocol }, async (url, request) => {
      expect(url.href).toBe(settings.endpoint);
      expect(request.redirect).toBe('error');
      expect(new Headers(request.headers).has('Authorization')).toBeFalse();
      const body = JSON.parse(String(request.body));
      expect(body).toMatchObject(
        protocol === 'ollama'
          ? { stream: false, options: { num_predict: 8192 } }
          : { stream: false, max_tokens: 8192 }
      );
      const message = { content: 'answer' };
      return Response.json(
        protocol === 'ollama' ? { message } : { choices: [{ message }] }
      );
    });
    expect(await ask([{ role: 'system', content: 'rules' }])).toBe('answer');
  });
}
