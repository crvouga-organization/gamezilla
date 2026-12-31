import { expect, test } from 'bun:test';
import { consoleApi, Unauthorized } from '../src/console-api';
import type { HttpReply, HttpRequest } from '../src/console-ports';
import { overview } from './overview-fixture';

function world(reply: HttpReply, token?: string) {
  const sent: HttpRequest[] = [];
  const api = consoleApi({
    send: async (request) => {
      sent.push(request);
      return reply;
    },
    tokens: { read: () => token },
  });
  return { api, sent };
}

test('the overview is a GET that carries the stored token', async () => {
  const { api, sent } = world({ status: 200, body: overview() }, 'secret');
  expect((await api.overview()).name).toBe('example/project');
  expect(sent).toEqual([
    {
      method: 'GET',
      path: '/api/overview',
      headers: { Authorization: 'Bearer secret' },
      body: undefined,
    },
  ]);
});

test('an action is a POST with a JSON body and returns its message', async () => {
  const { api, sent } = world({
    status: 200,
    body: { ok: true, message: 'Run started.' },
  });
  expect(await api.act('dispatch', {})).toEqual({ message: 'Run started.' });
  expect(sent[0]).toEqual({
    method: 'POST',
    path: '/api/dispatch',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
});

test('a 401 asks for a token and any other refusal carries its reason', async () => {
  const denied = world({ status: 401, body: { ok: false, error: 'No.' } });
  await expect(denied.api.overview()).rejects.toBeInstanceOf(Unauthorized);
  const refused = world({ status: 400, body: { ok: false, error: 'Bad id.' } });
  await expect(refused.api.act('queue-add', {})).rejects.toThrow('Bad id.');
  const silent = world({ status: 502, body: undefined });
  await expect(silent.api.act('resume', {})).rejects.toThrow(
    'The console API answered 502.'
  );
  const soft = world({ status: 200, body: { ok: false } });
  await expect(soft.api.act('resume', {})).rejects.toThrow(
    'The console API answered 200.'
  );
});

test('another base path is used when given', async () => {
  const sent: string[] = [];
  const api = consoleApi({
    send: async (request) => {
      sent.push(request.path);
      return { status: 200, body: overview() };
    },
    tokens: { read: () => undefined },
    base: 'https://factory.example.test/api',
  });
  await api.overview();
  expect(sent).toEqual(['https://factory.example.test/api/overview']);
});
