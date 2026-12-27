import { expect, test } from 'bun:test';
import {
  createServerContact,
  holdRequestsUntil,
} from '@product/app-root-client/server-contact';

async function drain(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
}

function firstVisit() {
  const contact = createServerContact();
  const sent: string[] = [];
  const send = holdRequestsUntil(contact.allowed, (input) => {
    sent.push(String(input));
    return Promise.resolve(new Response());
  });
  return { contact, sent, send };
}

// regression: first-tap-waits-for-the-app-to-download
test('nothing reaches the server until the visitor acts, then everything asked for does', async () => {
  const visit = firstVisit();
  const early = [visit.send('/api/query'), visit.send('/api/mutations')];
  await drain();
  expect(visit.sent).toEqual([]);
  visit.contact.allow();
  await Promise.all(early);
  await visit.send('/api/later');
  expect(visit.sent).toEqual(['/api/query', '/api/mutations', '/api/later']);
});

test('a request given up while held is refused and never sent', async () => {
  const visit = firstVisit();
  const abort = new AbortController();
  const held = visit.send('/api/query', { signal: abort.signal });
  const gone = visit.send(new Request('https://app.test/api/query'), {
    signal: AbortSignal.abort(new Error('left')),
  });
  abort.abort(new Error('left'));
  await expect(held).rejects.toThrow('left');
  await expect(gone).rejects.toThrow('left');
  visit.contact.allow();
  await drain();
  expect(visit.sent).toEqual([]);
});
