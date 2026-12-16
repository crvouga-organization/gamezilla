import { expect } from 'bun:test';
import { Then } from './define';

Then(
  'the bug report service confirms both reporting destinations are ready',
  async (w) => {
    const response = await w.http.fetch(
      `${w.origins.api}/api/bug-reports/health`
    );
    const answer = { status: response.status, body: await response.text() };
    expect(answer).toEqual({ status: 200, body: '{"receiving":true}' });
  }
);
