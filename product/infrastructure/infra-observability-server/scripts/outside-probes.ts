#!/usr/bin/env bun
// @io-wall-ok network process environment

import { connect } from 'node:tls';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { brandHost } from '@product/product-identity-shared/brand-hosts';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { requireTelemetryArchive } from '../src/metric-archive-source';
import { recordMetricsDocument } from '../src/metric-records';
import {
  type ProbePorts,
  type ProbeReading,
  probeDocument,
  probeTargets,
  runProbe,
} from '../src/outside-probes';

const PROBE_TIMEOUT_MS = 10_000;
const TLS_PORT = 443;

function certificateExpiry(host: string): Promise<number | null> {
  return new Promise((resolve) => {
    const socket = connect(
      { host, port: TLS_PORT, servername: host, timeout: PROBE_TIMEOUT_MS },
      () => {
        const expires = Date.parse(socket.getPeerCertificate().valid_to);
        socket.end();
        resolve(Number.isFinite(expires) ? Math.floor(expires / 1000) : null);
      }
    );
    socket.on('error', () => resolve(null));
    socket.on('timeout', () => {
      socket.destroy();
      resolve(null);
    });
  });
}

function option(argv: readonly string[], name: string): string | undefined {
  const at = argv.indexOf(`--${name}`);
  return at === -1 ? undefined : argv[at + 1]?.trim();
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const environment = option(argv, 'env') || 'prd';
  if (environment !== 'prd') {
    throw new Error(
      `--env ${environment} has no public hosts; outside probes only watch prd`
    );
  }
  const http = createGlobalHttpClient();
  const store = requireTelemetryArchive(process.env, http);
  const ports: ProbePorts = {
    http: {
      fetch: createDeadlineFetch({
        fetch: http.fetch,
        timers: wallTimers,
        timeoutMs: PROBE_TIMEOUT_MS,
      }),
    },
    now: () => wallClock.now(),
    certificateExpiry,
  };
  const atMs = wallClock.now();
  const readings: ProbeReading[] = [];
  for (const target of probeTargets({
    webHost: brandHost('www'),
    apiHost: brandHost('api'),
    brand: PRODUCT.brand.name,
    run: String(atMs),
  })) {
    readings.push(await runProbe(target, ports));
  }
  const recorded = await recordMetricsDocument(
    store,
    probeDocument({
      readings,
      environment,
      atMs,
      version: process.env['GITHUB_SHA']?.trim() || 'local',
    })
  );
  for (const reading of readings) {
    process.stdout.write(
      `outside-probes: ${reading.probe} ${reading.success ? 'passed' : 'FAILED'} in ${reading.seconds.toFixed(3)}s (${reading.detail})\n`
    );
  }
  process.stdout.write(`outside-probes: recorded ${recorded.key}\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`outside-probes: ${message}\n`);
  process.exitCode = 1;
});
