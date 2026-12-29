import { describe, expect, test } from 'bun:test';
import { createAlwaysAvailableOrigin } from '@platform/http-client-shared/origin-availability';
import type { HttpClient } from '@platform/http-client-shared/types';
import {
  createOriginAvailabilitySnapshot,
  HttpClientProvider,
  mayAnswer,
  OriginAvailabilityProvider,
  useHttpClient,
} from '@platform/http-context-client/solid';
import { Observation } from '@platform/ui-evidence-client/testing';
import { render, screen } from '@solidjs/testing-library';

describe('http-client solid bindings', () => {
  test('provides the injected client', () => {
    const client: HttpClient = {
      fetch: () => Promise.resolve(new Response('ok')),
    };
    let seen: HttpClient | undefined;
    function Probe() {
      seen = useHttpClient();
      return <Observation />;
    }
    render(() => (
      <HttpClientProvider value={client}>
        <Probe />
      </HttpClientProvider>
    ));
    expect(seen).toBe(client);
  });

  test('snapshot falls back to always-available without a provider', () => {
    function Probe() {
      const snapshot = createOriginAvailabilitySnapshot();
      return <Observation subject="result">{snapshot().phase}</Observation>;
    }
    render(() => <Probe />);
    expect(screen.getByRole('status')).toHaveTextContent('available');
  });

  test('snapshot reads the provided availability', () => {
    const availability = createAlwaysAvailableOrigin({
      healthUrl: 'https://api/health',
    });
    function Probe() {
      const snapshot = createOriginAvailabilitySnapshot();
      return <Observation subject="result">{snapshot().healthUrl}</Observation>;
    }
    render(() => (
      <OriginAvailabilityProvider value={availability}>
        <Probe />
      </OriginAvailabilityProvider>
    ));
    expect(screen.getByRole('status')).toHaveTextContent('https://api/health');
  });
});

test.each([
  ['available', false, true],
  ['available', undefined, true],
  ['probing', true, true],
  ['probing', false, false],
  ['probing', undefined, false],
  ['unavailable', false, false],
] as const)(
  'a server that is %s (not asked yet: %p) may answer: %p',
  (phase, notAskedYet, expected) => {
    expect(
      mayAnswer({
        phase,
        lastLatencyMs: null,
        healthUrl: 'https://api/health',
        ...(notAskedYet === undefined ? {} : { notAskedYet }),
      })
    ).toBe(expected);
  }
);
