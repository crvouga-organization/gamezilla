import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  readYamlFixture,
  valueAt,
} from '@platform/workspace-cli-harness/yaml-fixture';
import { guestLessonScreenshots } from './guest-lesson-evidence';

const ROOT = join(import.meta.dirname, '../../../..');
const CLIENT = join(ROOT, 'apps/client');

function readText(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), 'utf8');
}

test('iOS bundle includes PrivacyInfo.xcprivacy and export compliance exemption', () => {
  const privacyPath = join(CLIENT, 'ios/App/App/PrivacyInfo.xcprivacy');
  expect(existsSync(privacyPath)).toBe(true);
  const privacy = readFileSync(privacyPath, 'utf8');
  expect(privacy).toContain('<key>NSPrivacyTracking</key>');
  expect(privacy).toContain('<false/>');
  expect(privacy).toContain('<key>NSPrivacyCollectedDataTypes</key>');

  const pbxproj = readText('apps/client/ios/App/App.xcodeproj/project.pbxproj');
  expect(pbxproj).toContain('PrivacyInfo.xcprivacy in Resources');
  expect(pbxproj).toContain('store-billing-plugin.swift in Sources');
  expect(pbxproj).toContain('native-sqlite-plugin.swift in Sources');

  const infoPlist = readText('apps/client/ios/App/App/Info.plist');
  expect(infoPlist).toContain('<key>ITSAppUsesNonExemptEncryption</key>');
  expect(infoPlist).toContain('<false/>');
});

test('Android manifest and Capacitor config enforce secure local-only WebView', () => {
  const manifest = readText(
    'apps/client/android/app/src/main/AndroidManifest.xml'
  );
  expect(manifest).toContain('android:allowBackup="false"');
  expect(manifest).toContain('android:usesCleartextTraffic="false"');
  expect(manifest).toContain('android:enableOnBackInvokedCallback="true"');

  const capConfig = readText('apps/client/capacitor.config.ts');
  expect(capConfig).toContain("webDir: 'dist-mobile'");
  expect(capConfig).toContain("androidScheme: 'https'");
  expect(capConfig).toContain('allowMixedContent: false');
  expect(capConfig).toContain('webContentsDebuggingEnabled: false');
  expect(capConfig).not.toMatch(/\burl\s*:/);

  const mobileHtml = readText('apps/client/scripts/mobile-html.mts');
  expect(mobileHtml).toContain("default-src 'self'");
  expect(mobileHtml).toContain("object-src 'none'");
  expect(mobileHtml).toContain("base-uri 'none'");
  expect(mobileHtml).toContain("form-action 'none'");
});

test('first-party native billing and iOS SQLite plugins are wired without private WebKit scraping', () => {
  const capView = readText('apps/client/ios/App/App/CapacitorView.swift');
  expect(capView).toContain('registerPluginInstance(StoreBillingPlugin())');
  expect(capView).toContain('registerPluginInstance(NativeSqlitePlugin())');
  expect(capView).not.toContain('UserDefaults');
  expect(capView).not.toContain('localstorage.sqlite3');

  const mainActivity = readText(
    'apps/client/android/app/src/main/java/app/product/mobile/MainActivity.java'
  );
  expect(mainActivity).toContain('registerPlugin(StoreBillingPlugin.class)');
  expect(mainActivity).toContain('registerPlugin(SystemChromePlugin.class)');

  const gradle = readText('apps/client/android/app/build.gradle');
  expect(gradle).toContain('com.android.billingclient:billing:');
});

test('mobile workflow gates store credentials away from pull requests', () => {
  const workflow = readText('.github/workflows/deploy-mobile.yml');
  expect(workflow).not.toMatch(/^  pull_request/m);
  expect(workflow).toContain('environment: mobile-internal');
  expect(workflow).not.toMatch(/pull_request_target/);

  const testflight = readText('.github/actions/mobile-release/testflight.sh');
  const schemeMatch = /-scheme\s+(\S+)/.exec(testflight);
  expect(schemeMatch?.[1]).toBe('mobile');
  expect(
    existsSync(
      join(
        CLIENT,
        `ios/App/App.xcodeproj/xcshareddata/xcschemes/${schemeMatch?.[1]}.xcscheme`
      )
    )
  ).toBe(true);
  expect(testflight).toContain('testFlightInternalTestingOnly -bool YES');
  expect(testflight).toContain('CODE_SIGN_STYLE=Manual');
  expect(testflight).toContain('CODE_SIGN_IDENTITY=Apple Distribution');
  expect(testflight).toContain('PROVISIONING_PROFILE_SPECIFIER');
  expect(testflight).toContain('provisioningProfiles -json');
  expect(testflight).not.toContain('-allowProvisioningUpdates');
  expect(workflow).toContain('secrets.IOS_APP_STORE_PROFILE_B64');

  const playInternal = readText(
    '.github/actions/mobile-release/play-internal.mjs'
  );
  expect(playInternal).toContain('/tracks/internal');
  expect(playInternal).not.toContain('/tracks/production');

  const uploadIos = readText('.github/actions/mobile-release/upload-ios.mjs');
  expect(uploadIos).toContain("buildAudienceType !== 'INTERNAL_ONLY'");

  const playPromote = readText(
    '.github/actions/mobile-release/play-promote.mjs'
  );
  expect(playPromote).toContain('/tracks/internal');
  expect(workflow).toContain('environment: mobile-production');
});

test('no competing cross-platform UI or third-party subscription SaaS frameworks are installed', () => {
  const pkgTexts = [
    readText('apps/client/package.json'),
    readText('platform/device/device-capacitor-client/package.json'),
    readText('platform/payments/payments-app-stores-server/package.json'),
  ];
  for (const pkg of pkgTexts) {
    expect(pkg).not.toContain('react-native');
    expect(pkg).not.toContain('@ionic/core');
    expect(pkg).not.toContain('@ionic/react');
    expect(pkg).not.toContain('purchases-capacitor');
    expect(pkg).not.toContain('revenuecat');
  }
});

test('compact SpaceShell clears the top safe area inset on edge-to-edge mobile devices', () => {
  const spaceShell = readText(
    'product/spaces/space-ui-client/src/space-shell/index.tsx'
  );
  const barCss = readText(
    'platform/ui/ui-client/src/app-bar/bar-surface.module.css'
  );
  expect(spaceShell).toContain('frame="responsive"');
  expect(barCss).toMatch(
    /\.barFrame\[data-layout="compact"\]\s*\{[^}]*env\(safe-area-inset-top/
  );
});

test('mobile release infrastructure is declared in OpenTofu with draft-app Play fallback', () => {
  const globalVars = readText(
    'product/infrastructure/infra-shared/tofu/global.tfvars.json'
  );
  expect(globalVars).toContain('"mobile-internal"');
  expect(globalVars).toContain('"mobile-production"');

  const playMain = readText('apps/client/infra/play-publisher/main.tf');
  expect(playMain).toContain('androidpublisher.googleapis.com');
  expect(playMain).toContain('google_iam_workload_identity_pool_provider');
  expect(playMain).toContain("assertion.ref == 'refs/heads/main'");
  expect(playMain).toContain('PLAY_WORKLOAD_IDENTITY_PROVIDER');
  expect(playMain).toContain('PLAY_PUBLISHER_SERVICE_ACCOUNT');
  expect(
    existsSync(
      join(ROOT, 'apps/client/infra/play-publisher/.terraform.lock.hcl')
    )
  ).toBe(true);

  const playInternal = readText(
    '.github/actions/mobile-release/play-internal.mjs'
  );
  expect(playInternal).toContain("setInternalRelease('completed')");
  expect(playInternal).toContain("setInternalRelease('draft')");
});

const release = readYamlFixture(
  join(ROOT, '.github/workflows/deploy-mobile.yml')
);
const verify = readYamlFixture(
  join(ROOT, '.github/workflows/verify-mobile-tests.yml')
);
const jobs = valueAt(release, 'jobs');
const ios = valueAt(verify, 'jobs', 'mobile-ios');
const iosSteps = valueAt(ios, 'steps');
if (!Array.isArray(iosSteps)) throw new Error('Missing iOS steps');
const step = (id: string): unknown =>
  iosSteps.find((s: unknown) => valueAt(s, 'id') === id);
const index = (id: string) => iosSteps.indexOf(step(id));
const script = (id: string) => String(valueAt(step(id), 'run'));
const build = script('ios_build');
const simulator = script('simulator');
const uploads = iosSteps.filter(
  (s: unknown) => valueAt(s, 'if') === 'always()'
);

test('scheduled iOS tests and main releases use independent concurrency groups', () => {
  expect(valueAt(release, 'concurrency')).toBeUndefined();
  for (const [job, group] of Object.entries({
    'mobile-android': 'mobile-android-${{ github.ref }}',
    'mobile-play': 'mobile-play-internal',
    'mobile-testflight': 'mobile-testflight-internal',
    'mobile-play-promote': 'mobile-play-production',
  })) {
    expect(valueAt(jobs, job, 'concurrency')).toEqual({
      group,
      'cancel-in-progress': job === 'mobile-android',
    });
  }
  expect(valueAt(ios, 'concurrency')).toEqual({
    group: 'mobile-ios-${{ github.event_name }}-${{ github.ref }}',
    'cancel-in-progress': false,
  });
  expect(build).toContain('SWIFT_OPTIMIZATION_LEVEL=-Onone');
  expect(build).toContain('GCC_OPTIMIZATION_LEVEL=0');
  expect(build).toContain('SWIFT_COMPILATION_MODE=singlefile');
  expect(build).toContain('DEBUG_INFORMATION_FORMAT=dwarf');
  const testflight = readText('.github/actions/mobile-release/testflight.sh');
  expect(testflight).toContain('-configuration Release');
  expect(testflight).not.toContain('SWIFT_OPTIMIZATION_LEVEL=-Onone');
});

test('TestFlight-only dispatch skips Android and Play promotion', () => {
  const inputs = valueAt(release, 'on', 'workflow_dispatch', 'inputs');
  expect(valueAt(inputs, 'testflight_only', 'default')).toBe(false);
  expect(valueAt(release, 'on', 'pull_request')).toBeUndefined();
  expect(valueAt(jobs, 'mobile-android', 'if')).toBe(
    '${{ !inputs.testflight_only && !inputs.promote_play_version_code }}'
  );
  expect(valueAt(jobs, 'mobile-play', 'needs')).toBe('mobile-android');
  expect(valueAt(jobs, 'mobile-play-promote', 'if')).toContain(
    '!inputs.testflight_only'
  );
  expect(valueAt(jobs, 'mobile-testflight', 'needs')).toBeUndefined();
});

function guestBranch(run: string) {
  const body = run.split('if [[ "$GUEST_LESSONS" == true ]]; then')[1];
  return body?.split(/\n(?:else|fi)\n/)[0] ?? '';
}

test('only a guest dispatch adds the fixtures after mobile sync and skips OAuth injection', () => {
  const inputs = valueAt(verify, 'on', 'workflow_dispatch', 'inputs');
  expect(valueAt(inputs, 'guest_lessons', 'type')).toBe('boolean');
  expect(valueAt(inputs, 'guest_lessons', 'default')).toBe(false);
  expect(valueAt(ios, 'env', 'GUEST_LESSONS')).toBe(
    "${{ github.event_name == 'workflow_dispatch' && inputs.guest_lessons }}"
  );
  expect(valueAt(step('ios_prepare'), 'with', 'api-origin')).toBe(
    'https://127.0.0.1:18443'
  );
  expect(index('ios_prepare')).toBeLessThan(index('ios_build'));
  for (const id of ['ios_cache', 'ios_cache_save', 'ios_coverage'])
    expect(valueAt(step(id), 'if')).toContain("env.GUEST_LESSONS != 'true'");
  const fixture = guestBranch(build);
  expect(fixture.match(/guest-lesson[\w-]*\.swift/g)).toEqual([
    'guest-lessons.swift',
    'guest-lesson-moves.swift',
  ]);
  expect(fixture).toContain('>> tests/offline-startup.swift');
  expect(fixture).toMatch(
    /SWIFT_ACTIVE_COMPILATION_CONDITIONS=.* IOS_GUEST_LESSONS/
  );
  expect(fixture).not.toContain('sign-in-trace');
  expect(build).toContain('else\n  cat > App/public/sign-in-trace.js');
  expect(build).toContain(
    'MOBILE_API_HOST=127.0.0.1:18443 "$@" build-for-testing'
  );
});

test('the guest journey gets a fresh simulator per attempt and reports the passing attempt alone', () => {
  const guest = guestBranch(simulator);
  expect(guest).toContain('iPhone-17');
  expect(guest).toMatch(
    /for attempt in 1 2; do\s+device=\$\(xcrun simctl create/
  );
  expect(guest).toContain(
    '-only-testing:mobile-ui-tests/GuestLessonsTests/testOfflineGuestLessons '
  );
  expect(guest).toContain('simctl delete "$device"');
  expect(guest).toContain('attempt-$attempt.xcresult');
  expect(guest).not.toMatch(
    /retry-tests-on-failure|ios-oauth|GoogleSignInTests/
  );
  expect(guest.trim()).toEndWith('exit 1');
  const evidence = step('guest_evidence');
  expect(valueAt(evidence, 'if')).toBe("env.GUEST_LESSONS == 'true'");
  expect(valueAt(evidence, 'env', 'ATTEMPT')).toBe(
    '${{ steps.simulator.outputs.guest_attempt }}'
  );
  const report = script('guest_evidence');
  expect(report).toContain('attempt-$ATTEMPT.xcresult');
  expect(report).toContain('xcresulttool get test-results summary');
  expect(report).toContain('xcresulttool export attachments');
  expect(report).toContain('guest-lesson-evidence.ts');
});

test('one passing guest test must supply a distinct screenshot for every game and phase', () => {
  const summary = {
    result: 'Passed',
    totalTestCount: 1,
    passedTests: 1,
    failedTests: 0,
  };
  const attachments =
    'numberlink sokoban chess connect-four battleship quoridor word-tiles hearts pong light-cycles'
      .split(' ')
      .flatMap((game) =>
        ['menu', 'first-lesson', 'lesson-complete'].map((phase) => ({
          suggestedHumanReadableName: `${game}-${phase}_1_ABC.png`,
          exportedFileName: `${game}-${phase}.png`,
          isAssociatedWithFailure: false,
        }))
      );
  const id = 'GuestLessonsTests/testOfflineGuestLessons()';
  const check = (files: unknown, report = summary, testIdentifier = id) =>
    guestLessonScreenshots(report, [{ testIdentifier, attachments: files }]);
  expect(check(attachments).size).toBe(30);
  for (const changed of [
    { totalTestCount: 0 },
    { totalTestCount: 2 },
    { passedTests: 0 },
    { failedTests: 1 },
    { result: 'Failed' },
  ])
    expect(() => check(attachments, { ...summary, ...changed })).toThrow();
  expect(() => check(attachments, summary, 'Other/test()')).toThrow();
  expect(() => check(attachments.slice(1))).toThrow('numberlink-menu');
  for (const change of [
    { suggestedHumanReadableName: 'numberlink-first-lesson.png' },
    { exportedFileName: 'numberlink-first-lesson.png' },
    { exportedFileName: '../other.png' },
    { isAssociatedWithFailure: true },
  ]) {
    const altered = [{ ...attachments[0], ...change }, ...attachments.slice(1)];
    expect(() => check(altered)).toThrow();
  }
});

test('iOS preserves phase diagnostics when simulator work times out', () => {
  expect(valueAt(step('simulator'), 'timeout-minutes')).toBe(
    '${{ fromJSON(steps.ios_budget.outputs.minutes) }}'
  );
  for (const id of ['ios_prepare', 'ios_cache', 'ios_build'])
    expect(valueAt(step(id), 'timeout-minutes')).toBeGreaterThan(0);
  for (const upload of uploads)
    expect(valueAt(upload, 'timeout-minutes')).toBeLessThanOrEqual(3);
  expect(valueAt(uploads[0], 'with', 'path')).toBe(
    '${{ runner.temp }}/ios-phases.log'
  );
  expect(valueAt(uploads[1], 'with', 'name')).toStartWith('ios-tests-');
  const path = valueAt(uploads[1], 'with', 'path');
  for (const name of [
    'mobile.xcresult',
    'oauth.xcresult',
    'ios-guest',
    '*-swift-coverage.json',
  ])
    expect(path).toContain('${{ runner.temp }}/' + name);
});

test('iOS saves its build cache before simulator tests and recovers a lost simulator', () => {
  const restore = step('ios_cache');
  const save = step('ios_cache_save');
  expect(valueAt(restore, 'uses')).toStartWith('actions/cache/restore@');
  expect(valueAt(save, 'uses')).toStartWith('actions/cache/save@');
  expect(index('ios_build')).toBeGreaterThan(index('ios_cache'));
  expect(index('ios_cache_save')).toBeGreaterThan(index('ios_build'));
  expect(index('simulator')).toBeGreaterThan(index('ios_cache_save'));
  expect(valueAt(save, 'timeout-minutes')).toBeLessThanOrEqual(3);
  expect(valueAt(save, 'if')).toContain(
    "steps.ios_cache.outputs.cache-hit != 'true'"
  );
  expect(valueAt(save, 'with', 'key')).toBe(valueAt(restore, 'with', 'key'));
  expect(valueAt(restore, 'with', 'key')).toContain('macos26');
  expect(build).toContain('generic/platform=iOS Simulator');
  expect(build).toContain('ARCHS=arm64');
  expect(build).not.toContain('simctl boot');
  expect(simulator).toContain('ensure_simulator()');
  expect(simulator).toContain('com.apple.CoreSimulator.CoreSimulatorService');
  expect(simulator.match(/^ensure_simulator$/gm)).toHaveLength(2);
  expect(simulator).toContain('trap cleanup EXIT');
});

test('iOS stops a stuck simulator phase itself and keeps its output', () => {
  const minutes = valueAt(ios, 'timeout-minutes');
  expect(minutes).toBe('${{ inputs.guest_lessons && 45 || 25 }}');
  expect(valueAt(step('ios_budget'), 'env', 'JOB_MINUTES')).toBe(minutes);
  expect(script('ios_budget')).toContain('(JOB_MINUTES - 5) * 60');
  expect(script('ios_budget')).toContain('"seconds=');
  expect(valueAt(step('simulator'), 'env', 'STEP_SECONDS')).toBe(
    '${{ steps.ios_budget.outputs.seconds }}'
  );
  expect(simulator).toContain('step_deadline=');
  expect(simulator).toContain('bounded()');
  expect(simulator).toContain(
    'bounded 480 "boot simulator" xcrun simctl bootstatus'
  );
  expect(simulator).toContain('bounded "$cap" "xcodebuild test" xcodebuild');
  expect(simulator).not.toMatch(/^\s*xcrun simctl bootstatus/m);
  expect(simulator).toMatch(
    /^\s*run_tests \d+ -retry-tests-on-failure -test-iterations 2 -skip-testing/m
  );
  expect(simulator).toMatch(
    /^\s*run_tests \d+ -only-testing:mobile-ui-tests\/GoogleSignInTests/m
  );
  expect(simulator).toContain('output tail');
  expect(script('ios_start')).toContain('vm.loadavg');
});

test('iOS simulator tests run on macos-26 with Xcode 26.6 and TestFlight archives on a hosted Mac', () => {
  expect(valueAt(ios, 'runs-on')).toBe('macos-26');
  expect(valueAt(jobs, 'mobile-testflight', 'runs-on')).toBe('macos-26');
  for (const id of ['ios_build', 'simulator', 'ios_coverage', 'guest_evidence'])
    expect(valueAt(step(id), 'env', 'DEVELOPER_DIR')).toBe(
      '/Applications/Xcode_26.6.app/Contents/Developer'
    );
  expect(build).toContain(
    'button[data-component="SocialSignInButton"][data-provider="google"]'
  );
  expect(simulator).toContain('iOS-26-');
  for (const run of [build, simulator])
    expect(run).toContain('-enableCodeCoverage YES');
  expect(valueAt(step('ios_coverage'), 'working-directory')).toBe(
    'apps/client/ios/App'
  );
  const report = script('ios_coverage');
  expect(report).toContain('for suite in mobile oauth');
  expect(report).toContain('xcrun xccov view --report --json');
  expect(report).toContain('swift-coverage.ts" --xcode');
});

test('mobile:play can sign independently and rejects incomplete credential groups', () => {
  const steps = valueAt(jobs, 'mobile-play', 'steps');
  if (!Array.isArray(steps)) throw new Error('Missing mobile-play steps');
  const checkIndex = steps.findIndex(
    (step: unknown) => valueAt(step, 'id') === 'play_config'
  );
  expect(checkIndex).toBeGreaterThan(0);
  const checkScript = String(valueAt(steps[checkIndex], 'run'));
  for (const name of [
    'ANDROID_UPLOAD_STORE_B64',
    'ANDROID_STORE_PASSWORD',
    'ANDROID_KEY_PASSWORD',
    'ANDROID_KEY_ALIAS',
    'PLAY_WORKLOAD_IDENTITY_PROVIDER',
    'PLAY_PUBLISHER_SERVICE_ACCOUNT',
  ]) {
    expect(checkScript).toContain(name);
  }
  expect(checkScript).toContain('configured=false');
  expect(checkScript).toContain('configured=true');
  expect(checkScript).toContain('Incomplete Google Play internal release');
  const published = steps.findIndex(
    (step: unknown) => valueAt(step, 'name') === 'Release to internal testers'
  );
  expect(published).toBeGreaterThan(checkIndex);
  const signed = steps.findIndex(
    (step: unknown) => valueAt(step, 'id') === 'signed'
  );
  expect(signed).toBeGreaterThan(checkIndex);
  expect(signed).toBeLessThan(published);
  for (const step of steps.slice(checkIndex + 1, signed + 1)) {
    expect(valueAt(step, 'if')).toBe(
      "steps.play_config.outputs.signing == 'true'"
    );
  }
  for (const step of steps.slice(signed + 1, published + 1)) {
    expect(valueAt(step, 'if')).toBe(
      "steps.play_config.outputs.configured == 'true'"
    );
  }
  checkPlayCredentials(checkScript);
});

function checkPlayCredentials(checkScript: string) {
  const signing = {
    ANDROID_UPLOAD_STORE_B64: 'fixture',
    ANDROID_STORE_PASSWORD: 'fixture',
    ANDROID_KEY_PASSWORD: 'fixture',
    ANDROID_KEY_ALIAS: 'upload',
  };
  const publisher = {
    PLAY_WORKLOAD_IDENTITY_PROVIDER: 'fixture',
    PLAY_PUBLISHER_SERVICE_ACCOUNT: 'fixture',
  };
  const empty = Object.fromEntries(
    Object.keys({ ...signing, ...publisher }).map((name) => [name, ''])
  );
  const run = (settings: Record<string, string>) =>
    Bun.spawnSync(
      ['bash', '-c', checkScript.replaceAll('>> "$GITHUB_OUTPUT"', '')],
      { env: { ...empty, ...settings } }
    );
  expect(run({}).stdout.toString()).toContain('configured=false');
  expect(run({ ANDROID_KEY_ALIAS: 'upload' }).exitCode).toBe(1);
  expect(run(publisher).exitCode).toBe(1);
  expect(
    run({ ...signing, PLAY_PUBLISHER_SERVICE_ACCOUNT: 'fixture' }).exitCode
  ).toBe(1);
  const offline = run(signing);
  expect(offline.exitCode).toBe(0);
  expect(offline.stdout.toString()).toContain('signing=true');
  expect(offline.stdout.toString()).toContain('configured=false');
  const ready = run({ ...signing, ...publisher });
  expect(ready.exitCode).toBe(0);
  expect(ready.stdout.toString()).toContain('signing=true');
  expect(ready.stdout.toString()).toContain('configured=true');
}

test('Numberlink Android runs on schedule and on demand, never on a PR', () => {
  const drag = valueAt(verify, 'jobs', 'mobile-android-drag');
  expect(drag).toBeDefined();
  expect(valueAt(verify, 'on', 'push')).toBeUndefined();
  expect(valueAt(drag, 'if')).toBe('${{ !inputs.guest_lessons }}');
  expect(valueAt(drag, 'concurrency')).toEqual({
    group: 'mobile-android-drag-${{ github.ref }}',
    'cancel-in-progress': false,
  });
  expect(valueAt(drag, 'permissions')).toBeUndefined();
});

test('scheduled iOS tests cannot publish to either store', () => {
  expect(valueAt(verify, 'on', 'schedule')).toEqual([{ cron: '7 */6 * * *' }]);
  expect(valueAt(ios, 'if')).toBeUndefined();
  expect(valueAt(release, 'on', 'schedule')).toBeUndefined();
  for (const job of [
    'mobile-play',
    'mobile-testflight',
    'mobile-play-promote',
  ]) {
    expect(valueAt(verify, 'jobs', job)).toBeUndefined();
    expect(valueAt(jobs, job, 'if')).toContain(
      "github.ref == 'refs/heads/main'"
    );
  }
  expect(valueAt(jobs, 'mobile-play-promote', 'if')).toContain(
    "github.event_name == 'workflow_dispatch'"
  );
});
