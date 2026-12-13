#!/usr/bin/env bun
// @io-wall-ok process
import {
  evaluateMobileReadiness,
  formatReadinessReport,
  MOBILE_RELEASE_SPEC,
  MOBILE_VALIDATORS,
  type ParsedMobileIdentity,
  parseMobileIdentityJson,
} from './mobile-release-config';
import {
  ghClient,
  line,
  prompter,
  runExec,
  runInteractive,
} from './mobile-release-setup-io';
import {
  stepAndroidKeystore,
  stepGcpPlayPublisherIaC,
} from './mobile-release-setup-steps';
import {
  readMobileReadinessSnapshot,
  readRawProductIdentity,
  resolveGitHubRepo,
} from './mobile-release-status';
import { stepAppleTestFlight } from './mobile-release-testflight';

type SetupScope = {
  readonly ios: boolean;
  readonly android: boolean;
  readonly links: boolean;
};

function parseScope(argv: readonly string[]): SetupScope {
  const flags = new Set(argv);
  for (const flag of flags) {
    if (!['--ios', '--android', '--links'].includes(flag))
      throw new Error(
        'Unknown option ' + flag + '. Run bun run mobile:setup --help.'
      );
  }
  const explicit =
    flags.has('--ios') || flags.has('--android') || flags.has('--links');
  if (!explicit) return { ios: true, android: true, links: true };
  return {
    ios: flags.has('--ios'),
    android: flags.has('--android'),
    links: flags.has('--links'),
  };
}

async function stepIdentityAndEnvironments(
  repo: string
): Promise<ParsedMobileIdentity> {
  process.stdout.write('\n=== 1. Product Identity & GitHub Environments ===\n');
  const raw = readRawProductIdentity(repo);
  if (raw === null) {
    throw new Error(
      'PRODUCT_IDENTITY_JSON repo variable is missing. Configure product identity first.'
    );
  }
  const identity = parseMobileIdentityJson(raw);
  process.stdout.write(
    `[OK] Android Package ID: ${identity.androidPackageId}\n`
  );
  for (const envName of [
    MOBILE_RELEASE_SPEC.envs.internal,
    MOBILE_RELEASE_SPEC.envs.production,
  ]) {
    ghClient.ensureMainOnlyEnv(repo, envName);
    process.stdout.write(
      `[OK] GitHub environment "${envName}" locked to main branch\n`
    );
  }
  process.stdout.write(
    `     Environments: https://github.com/${repo}/settings/environments\n`
  );
  return identity;
}

async function stepDeepLinks(repo: string): Promise<void> {
  process.stdout.write('\n=== 5. Universal Links / App Links (Optional) ===\n');
  const { snapshot } = readMobileReadinessSnapshot(repo);
  if (snapshot.production.variables.has('PLAY_APP_SIGNING_CERTIFICATES')) {
    process.stdout.write(
      '[OK] PLAY_APP_SIGNING_CERTIFICATES is already set.\n'
    );
    return;
  }
  process.stdout.write(
    'Find your Play App Signing SHA-256 fingerprint in Google Play Console:\n' +
      '  https://play.google.com/console\n' +
      '  (Select app -> Test and release / Setup -> App integrity -> App signing)\n'
  );
  const setPlayFp = await prompter.confirm(
    'Set PLAY_APP_SIGNING_CERTIFICATES now?',
    false
  );
  if (!setPlayFp) return;
  const fp = await prompter.validated(
    'SHA-256 certificate fingerprint(s) (comma-separated if multiple)',
    MOBILE_VALIDATORS.sha256Fingerprint
  );
  ghClient.setEnvVar(
    repo,
    MOBILE_RELEASE_SPEC.envs.webProduction,
    'PLAY_APP_SIGNING_CERTIFICATES',
    fp
  );
  process.stdout.write(
    `[OK] Set PLAY_APP_SIGNING_CERTIFICATES in ${MOBILE_RELEASE_SPEC.envs.webProduction}\n`
  );
}

function ensureGitHubLogin() {
  if (!Bun.which('gh'))
    throw new Error('Install GitHub CLI from https://cli.github.com/');
  if (
    !runExec(['gh', 'auth', 'status', '--active', '--hostname', 'github.com'])
      .ok &&
    !runInteractive([
      'gh',
      'auth',
      'login',
      '--hostname',
      'github.com',
      '--web',
    ])
  )
    throw new Error('GitHub sign-in failed.');
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    line(
      'bun run mobile:setup --ios   Configure TestFlight and optionally start a main build.\nRequires Bun, gh, OpenSSL and Apple Developer access. Use --android or --links for other platforms. With no flags, configure all platforms.'
    );
    return;
  }
  if (!process.stdin.isTTY) {
    throw new Error('mobile:setup must be run in an interactive terminal.');
  }
  const scope = parseScope(process.argv.slice(2));
  ensureGitHubLogin();
  const repo = resolveGitHubRepo();
  process.stdout.write(`Mobile Release Setup Wizard (${repo})\n`);
  if (scope.android) {
    const identity = await stepIdentityAndEnvironments(repo);
    await stepAndroidKeystore(repo, identity);
    await stepGcpPlayPublisherIaC(repo, identity);
  }
  if (scope.ios) {
    await stepAppleTestFlight(repo);
    if (!scope.android && !scope.links) return;
  }
  if (scope.links) {
    await stepDeepLinks(repo);
  }
  process.stdout.write('\n=== Final Readiness Summary ===\n');
  const finalState = readMobileReadinessSnapshot(repo);
  const report = evaluateMobileReadiness(finalState.snapshot);
  process.stdout.write(`${formatReadinessReport(report)}\n\n`);
  process.stdout.write(
    `GitHub Environments: https://github.com/${repo}/settings/environments\n` +
      `Mobile Workflow:     https://github.com/${repo}/actions/workflows/mobile.yml\n`
  );
  if (report.iosReady || report.androidReady) {
    process.stdout.write(
      'Next step: merge PR into main (or run `gh workflow run mobile.yml --ref main`) to deploy to internal testing.\n'
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
