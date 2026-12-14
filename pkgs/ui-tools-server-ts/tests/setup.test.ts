import { expect, test } from 'bun:test';
import { renderToolDocument, type ToolDocument } from '../src/setup';

const dangerous = '"><script>untrusted()</script>';
const cases: readonly [ToolDocument, string][] = [
  [
    {
      task: 'directory',
      groups: [
        { name: dangerous, choices: [{ id: dangerous, label: 'Test' }] },
      ],
    },
    'name="tool"',
  ],
  [
    {
      task: 'operation',
      title: dangerous,
      body: {
        task: 'repository',
        brand: dangerous,
        repo: 'example/repo',
        operation: { task: 'execute', label: 'Run' },
      },
    },
    '>Run</button>',
  ],
  [{ task: 'database', port: 5544 }, 'name="sql"'],
  [
    { task: 'simulators', devices: [{ id: dangerous, name: dangerous }] },
    'name="device"',
  ],
  [{ task: 'workflows', repo: dangerous, finished: false }, 'Finish'],
  [{ task: 'workspace-access' }, 'name="cache"'],
  [
    {
      task: 'configure-secrets',
      repo: dangerous,
      environment: 'dev',
      entries: [{ name: dangerous, managed: true, hint: dangerous }],
      requested: true,
    },
    'autocomplete="new-password"',
  ],
  [
    { task: 'rotate-token', team: dangerous, token: dangerous },
    'name="rotate"',
  ],
  [{ task: 'connect-repository', testFlight: true }, 'name="scope"'],
  [{ task: 'connect-repository', testFlight: false }, 'name="github"'],
  [{ task: 'app-links', packageId: dangerous }, 'name="fingerprint"'],
  [
    { task: 'android', packageId: dangerous, namespace: dangerous },
    'name="apply"',
  ],
  [{ task: 'reuse-signing' }, 'name="build"'],
  [{ task: 'identify-team', bundle: dangerous }, 'name="bundle"'],
  [
    { task: 'check-credentials', team: dangerous, brand: dangerous },
    'name="changeTeam"',
  ],
  [
    {
      task: 'confirm-registration',
      team: dangerous,
      owner: dangerous,
      evidence: dangerous,
      bundle: dangerous,
    },
    'name="verified" required',
  ],
  [
    { task: 'register-app', brand: dangerous, bundle: dangerous },
    'Check for the new app',
  ],
  ...[true, false].map(
    (saved) =>
      [
        {
          task: 'sign',
          saved,
          brand: dangerous,
          owner: dangerous,
          bundle: dangerous,
          appId: dangerous,
          secrets: [dangerous],
          variables: [dangerous],
        },
        'name="save" required',
      ] satisfies [ToolDocument, string]
  ),
];
for (const [form, control] of cases) {
  test(
    'the operation offering ' + control + ' safely supports cancellation',
    () => {
      const html = renderToolDocument({
        title: dangerous,
        message: { task: 'problem', message: dangerous },
        operation: form,
        session: { csrf: 'session-token' },
      });
      expect(html).toContain(control);
      expect(html).not.toContain('<script>');
      expect(html).toContain('role="alert"');
      expect(html).toContain('name="_cancel"');
      expect(html.match(/name="_csrf" value="session-token"/g)).toHaveLength(2);
      expect(html.match(/<\/form>/g)).toHaveLength(2);
    }
  );
}
for (const result of ['requested', 'skipped', 'unconfirmed'] as const) {
  test(
    'distribution ' + result + ' gives the corresponding next action',
    () => {
      const message: ToolDocument = {
        task: 'distribution',
        repo: dangerous,
        result,
        signing: {
          source: 'verified',
          appId: dangerous,
          invitation: dangerous,
        },
      };
      const html = renderToolDocument({ title: 'Signing', message });
      expect(html.includes('Install on your iPhone')).toBe(
        result === 'requested'
      );
      expect(html.includes('Build request unconfirmed')).toBe(
        result === 'unconfirmed'
      );
      expect(html).toContain('Check Mobile runs');
      expect(html).not.toContain('<form');
      expect(html).not.toContain('<script>');
    }
  );
}
test('completed tools never reinterpret untrusted results as markup', () => {
  for (const message of [
    dangerous,
    { task: 'query-result', output: dangerous },
    { task: 'notice', message: dangerous },
    { task: 'result', text: JSON.stringify({ label: dangerous }) },
    {
      task: 'android-result',
      email: dangerous,
      hasBundle: true,
      packageId: dangerous,
    },
  ] as const) {
    const html = renderToolDocument({ title: 'Result', message });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  }
});

test.each(['https://example.org', '//example.org', '/s/../external'])(
  'an invalid submission path is rejected for %s',
  (action) => {
    expect(() =>
      renderToolDocument({
        title: 'Setup',
        message: 'Choose',
        session: { csrf: 'proof', action },
      })
    ).toThrow('Invalid setup session path');
  }
);
