import { describe, expect, test } from 'bun:test';
import {
  createOriginAvailabilitySnapshot,
  HttpClientProvider,
  OriginAvailabilityProvider,
  useHttpClient,
} from '@pkgs/http-client-client-ts/solid';
import { createAlwaysAvailableOrigin } from '@pkgs/http-client-shared-ts/origin-availability';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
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
