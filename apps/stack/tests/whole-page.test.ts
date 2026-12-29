import { expect, test } from 'bun:test';
import { paintedWhole } from '../scripts/whole-page';

const html = (body: string): Response =>
  new Response(body, {
    status: 201,
    headers: { 'content-type': 'text/html; charset=utf-8', 'x-kept': 'yes' },
  });

// regression: provider-page-painted-in-pieces
test('a page of the sign-in provider waits with its first paint for its last element', async () => {
  const page = paintedWhole(
    html(
      '<!doctype html><html><head><title>Sign in</title></head><body><p>Continue</p></body></html>'
    )
  );
  expect(page.status).toBe(201);
  expect(page.headers.get('x-kept')).toBe('yes');
  expect(await page.text()).toBe(
    '<!doctype html><html><head><link rel="expect" href="#whole-page" blocking="render"><title>Sign in</title></head><body><p>Continue</p><i id="whole-page" hidden></i></body></html>'
  );
});

test('an answer that is no page goes through as it is', () => {
  const answer = Response.json({ access_token: 'token' });
  expect(paintedWhole(answer)).toBe(answer);
});
