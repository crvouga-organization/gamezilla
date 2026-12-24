// @io-wall-ok process

import {
  readTlcManifest,
  runTlcPool,
  tlcPassed,
} from '@platform/sync-engine-harness/formal-tools';

const NIGHTLY_LIMITS = { heapMb: 3072, timeoutMs: 25 * 60_000 };

async function runNightlyChecks(): Promise<boolean> {
  const manifest = readTlcManifest();
  const only = process.argv[2];
  const checks = manifest.nightly.filter(
    (check) => only === undefined || check.id === only
  );
  if (!checks.length)
    throw new Error('No nightly TLC check matched ' + String(only));
  const results = await runTlcPool(
    checks.map((check) => check.config),
    NIGHTLY_LIMITS
  );
  let failed = false;
  for (const [index, check] of checks.entries()) {
    const result = results[index];
    if (result === undefined) {
      throw new Error(`no TLC result for nightly check ${check.id}`);
    }
    const run = 'error' in result ? undefined : result;
    const passed = run !== undefined && tlcPassed(check, run);
    process.stdout.write(
      `${passed ? 'ok    ' : 'FAILED'} ${check.id} (${check.config}): ${String(run?.distinctStates ?? 'no run')} distinct states\n`
    );
    if (!passed) {
      failed = true;
      console.error(run?.output.slice(-2000) ?? JSON.stringify(result));
    }
  }
  return failed;
}

if (await runNightlyChecks()) process.exitCode = 1;
