// @io-wall-ok network
import { expect, spyOn, test } from 'bun:test';
import {
  buildVlmRubricPrompt,
  critiqueExperience,
  parseVlmCritiqueResponse,
} from '@product/experience-coverage-harness/vlm-critique';
import { fixtureScore } from './report-fixture';

const frame = {
  key: 'room--guest:mobile',
  title: 'Room',
  storyName: 'Guest',
  width: 390,
  height: 844,
  globals: { theme: 'dark' },
  context: 'Guest intends to join. Dialog role. Compare with room--host.',
  violations: [
    {
      category: 'layout',
      rule: 'overflow',
      target: 'dialog',
      detail: 'probe result',
    },
  ],
  png: Buffer.from('mock PNG'),
};

const issue = {
  severity: 'major' as const,
  category: 'clipping',
  element: 'Join game',
  evidence: 'The right edge of the dialog cuts through the word game.',
  rect: { x: 280, y: 500, width: 90, height: 40 },
  description: 'A guest cannot read the full action label.',
  suggestion: 'Let the button label wrap within the dialog.',
};

function reply(...issues: unknown[]) {
  return JSON.stringify({
    summary: 'Dialog review',
    overallScore: issues.length ? 65 : 95,
    issues,
  });
}

test('rejects malformed findings instead of repairing or dropping them', () => {
  for (const invalid of [
    { severity: 'unknown' },
    { category: 'random' },
    { element: ' ' },
    { description: '' },
    { suggestion: null },
    { evidence: '' },
    { rect: { ...issue.rect, width: 0 } },
    { rect: { ...issue.rect, x: -1 } },
  ]) {
    expect(
      parseVlmCritiqueResponse(reply({ ...issue, ...invalid }), 'test')
    ).toBeNull();
  }
});

test('requires complete, distinct, in-viewport evidence for live reviews', () => {
  for (const raw of [
    'not JSON',
    '{}',
    reply(issue, issue),
    reply(issue, null),
    reply({ ...issue, evidence: issue.description }),
    reply({
      ...issue,
      severity: 'minor',
      evidence: undefined,
      rect: undefined,
    }),
    reply({ ...issue, rect: { ...issue.rect, x: 301 } }),
    reply({ ...issue, rect: { ...issue.rect, y: 805 } }),
    reply({ ...issue, rect: { ...issue.rect, x: 0.1 } }),
    reply().replace('95', '101'),
    reply().replace('95', 'null'),
  ])
    expect(parseVlmCritiqueResponse(raw, 'test', frame)).toBeNull();
  expect(parseVlmCritiqueResponse(reply(issue), 'test', frame)?.issues).toEqual(
    [issue]
  );
});

test('grounds the shared rubric in purpose, DOM, calibration examples and visual hints', () => {
  const screen = fixtureScore();
  const prompt = buildVlmRubricPrompt({ ...screen, rank: 1 });
  const instructions = prompt.split('\n').slice(0, -1).join('\n');
  expect(instructions.length).toBeLessThanOrEqual(1_600);
  for (const text of [
    screen.caption,
    'Play Now',
    'bad text contrast',
    'spectator',
    'critical overlap',
    'minor spacing',
  ])
    expect(prompt).toContain(text);
});

async function withProvider(
  responses: (string | number)[],
  run: (requests: string[]) => Promise<void>
) {
  const env = {
    UI_QUALITY_VLM_API_KEY: 'mock',
    UI_QUALITY_VLM_MODEL: 'fixture-model',
    UI_QUALITY_VLM_BASE_URL: 'https://fixture.invalid/v1',
  };
  const previous = Object.keys(env).map(
    (key) => [key, process.env[key]] as const
  );
  const requests: string[] = [];
  const stub = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      (_url: RequestInfo | URL, init?: RequestInit) => {
        if (typeof init?.body !== 'string')
          throw new Error('Expected JSON request');
        requests.push(init.body);
        const next = responses.shift();
        if (next === undefined) throw new Error('Unexpected VLM request');
        return Promise.resolve(
          typeof next === 'number'
            ? new Response(null, { status: next })
            : Response.json({ choices: [{ message: { content: next } }] })
        );
      },
      { preconnect: globalThis.fetch.preconnect }
    )
  );
  try {
    Object.assign(process.env, env);
    await run(requests);
  } finally {
    stub.mockRestore();
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('requires a blind second review and retains both observations and the reproduction key', async () => {
  const confirmation = {
    ...issue,
    evidence: 'Only the letters ga are visible.',
    rect: { ...issue.rect, x: 282 },
  };
  await withProvider([reply(issue), reply(confirmation)], async (requests) => {
    const findings = await critiqueExperience(frame);
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      for (const text of [
        frame.context,
        frame.key,
        'dark',
        frame.png.toString('base64'),
      ])
        expect(request).toContain(text);
    }
    expect(requests[0]).toContain('probe result');
    expect(requests[1]).not.toContain('probe result');
    expect(requests[1]).not.toContain(issue.evidence);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      category: 'critique',
      rule: 'clipping',
      target: 'Join game',
    });
    for (const text of [
      frame.key,
      issue.severity,
      issue.evidence,
      confirmation.evidence,
      issue.suggestion,
    ])
      expect(findings[0]?.detail).toContain(text);
  });
});

test('rejects unavailable, malformed and unconfirmed reviews without caching them', async () => {
  const input = { ...frame, key: 'reject' };
  const elsewhere = { ...issue, rect: { ...issue.rect, y: 20 } };
  await withProvider(
    [503, '{}', reply(issue), reply(), reply(issue), reply(elsewhere), reply()],
    async (requests) => {
      process.env['UI_QUALITY_VLM_API_KEY'] = '';
      await expect(critiqueExperience(input)).rejects.toThrow('API_KEY');
      expect(requests).toHaveLength(0);
      process.env['UI_QUALITY_VLM_API_KEY'] = 'mock';
      await expect(critiqueExperience(input)).rejects.toThrow('503');
      await expect(critiqueExperience(input)).rejects.toThrow('Invalid VLM');
      await expect(critiqueExperience(input)).rejects.toThrow('Unconfirmed');
      await expect(critiqueExperience(input)).rejects.toThrow('Unconfirmed');
      expect(await critiqueExperience(input)).toEqual([]);
      expect(requests).toHaveLength(7);
    }
  );
});

test('reuses only identical screenshots, scenario evidence and provider settings in this process', async () => {
  const input = { ...frame, key: 'cached' };
  const variants = [
    { ...input, png: Buffer.from('changed') },
    { ...input, width: 391 },
    { ...input, globals: { theme: 'light' } },
    { ...input, context: 'Different purpose' },
    { ...input, violations: [] },
    { ...input, key: 'other' },
  ];
  await withProvider(
    Array<string>(variants.length + 4).fill(reply()),
    async (requests) => {
      await critiqueExperience(input);
      await critiqueExperience({ ...input });
      expect(requests).toHaveLength(1);
      for (const variant of variants) await critiqueExperience(variant);
      process.env['UI_QUALITY_VLM_MODEL'] = 'changed-model';
      await critiqueExperience(input);
      process.env['UI_QUALITY_VLM_BASE_URL'] = 'https://changed.invalid/v1';
      await critiqueExperience(input);
      process.env['UI_QUALITY_VLM_API_KEY'] = 'rotated';
      await critiqueExperience(input);
      expect(requests).toHaveLength(variants.length + 4);
    }
  );
});
