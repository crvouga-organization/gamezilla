import { expect, test } from 'bun:test';
import type { AgentTool } from '@platform/os-server/tool-form';
import { agentRequest } from './tool-agent';
import { reportPage } from './tool-output';

function fixture() {
  const calls: FormData[] = [];
  const tool: AgentTool = {
    title: 'Fixture',
    view() {
      throw new Error('Unexpected rendering');
    },
    agent: {
      inputs: {
        ids: 'strings',
        accepted: 'boolean',
        limit: 'integer',
        topic: ['alpha', 'beta'],
        token: 'string',
        file: 'file',
      },
      required: ['topic'],
      writes: 'Test write.',
    },
    async submit(form) {
      calls.push(form);
      if (form.has('token')) throw new Error('private');
      return {
        done: true,
        content: 'private',
        data: { count: form.getAll('ids').length },
        failed: form.has('accepted'),
      };
    },
  };
  return { calls, registry: { list: () => [], select: async () => tool } };
}

test('agent input fails closed without invoking the operation or reflecting secrets', async () => {
  const { calls, registry } = fixture();
  const args = ['--run', 'fixture', '--stdin'];
  const read = async () => ({ topic: 'alpha' });
  expect((await agentRequest(args, registry, read)).ok).toBeFalse();
  for (const input of [
    null,
    [],
    {},
    { topic: 'private' },
    { topic: 'alpha', private: true },
    { topic: 'alpha', limit: '2' },
    { topic: 'alpha', accepted: 'false' },
    { topic: 'alpha', ids: [2] },
  ]) {
    const response = await agentRequest(
      [...args, '--apply'],
      registry,
      async () => input
    );
    expect(response.ok).toBeFalse();
    expect(JSON.stringify(response)).not.toContain('private');
  }
  expect(calls).toHaveLength(0);
});

test('agent runs once, returns data only and preserves partial failures', async () => {
  const { calls, registry } = fixture();
  const run = (input: object) =>
    agentRequest(
      ['--run', 'fixture', '--apply', '--stdin'],
      registry,
      async () => ({ topic: 'alpha', ...input })
    );
  expect(await run({ ids: ['a', 'b'], accepted: false, limit: 3 })).toEqual({
    ok: true,
    data: { count: 2 },
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.get('limit')).toBe('3');
  expect(await run({ accepted: true })).toMatchObject({
    ok: false,
    data: { count: 0 },
  });
  const result = await run({ token: 'private' });
  expect(result.ok).toBeFalse();
  expect(JSON.stringify(result)).not.toContain('private');
});

test('agent reports preserve structured rows and redact secrets', () => {
  expect(reportPage('{"token":"private"}\n{"id":1}').data).toEqual([
    { token: '[redacted]' },
    { id: 1 },
  ]);
});

test('agent files preserve the basename used to infer Apple key IDs', async () => {
  const { calls, registry } = fixture();
  const result = await agentRequest(
    ['--run', 'fixture', '--apply', '--stdin'],
    registry,
    async () => ({ topic: 'alpha', file: import.meta.path })
  );
  expect(result.ok).toBeTrue();
  const file = calls[0]?.get('file');
  expect(file instanceof File && file.name).toBe('tool-agent.test.ts');
});

test('agent output omits multiword credentials and authorization headers', () => {
  const value = reportPage(
    JSON.stringify({
      authorization: 'Bearer private',
      client_secret: 'two private words',
      log: 'Authorization: Basic private',
    })
  );
  expect(JSON.stringify(value)).not.toContain('private');
});

test('reports preserve negative findings and the failing exit status', async () => {
  const { registry } = fixture();
  const tool = await registry.select();
  tool.submit = async () => reportPage('{"healthy":false}', 1);
  const result = await agentRequest(
    ['--run', 'fixture', '--apply', '--stdin'],
    registry,
    async () => ({ topic: 'alpha' })
  );
  expect(result).toMatchObject({ ok: false, data: { healthy: false } });
});

test('only the declared review scope can run without write permission', async () => {
  const { registry, calls } = fixture();
  const tool = await registry.select();
  tool.agent.readOnlyScope = 'review';
  tool.agent.inputs['scope'] = ['review', 'publish'];
  const args = ['--run', 'fixture', '--stdin'];
  for (const scope of ['publish', 'review']) {
    const result = await agentRequest(args, registry, async () => ({
      topic: 'alpha',
      scope,
    }));
    expect(result.ok).toBe(scope === 'review');
  }
  expect(calls).toHaveLength(1);
});
