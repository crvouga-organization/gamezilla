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

test('scheduled iOS tests and main releases use independent concurrency groups', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/deploy-mobile.yml')
  );
  expect(valueAt(workflow, 'concurrency')).toBeUndefined();
  expect(valueAt(workflow, 'jobs', 'mobile-android', 'concurrency')).toEqual({
    group: 'mobile-android-${{ github.ref }}',
    'cancel-in-progress': true,
  });
  const tests = readYamlFixture(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml')
  );
  expect(valueAt(tests, 'jobs', 'mobile-ios', 'concurrency')).toEqual({
    group: 'mobile-ios-${{ github.event_name }}-${{ github.ref }}',
    'cancel-in-progress': false,
  });
  expect(valueAt(workflow, 'jobs', 'mobile-play', 'concurrency')).toEqual({
    group: 'mobile-play-internal',
    'cancel-in-progress': false,
  });
  expect(valueAt(workflow, 'jobs', 'mobile-testflight', 'concurrency')).toEqual(
    {
      group: 'mobile-testflight-internal',
      'cancel-in-progress': false,
    }
  );
  expect(
    valueAt(workflow, 'jobs', 'mobile-play-promote', 'concurrency')
  ).toEqual({
    group: 'mobile-play-production',
    'cancel-in-progress': false,
  });

  const rawWorkflow = readText('.github/workflows/verify-mobile-tests.yml');
  expect(rawWorkflow).toContain('SWIFT_OPTIMIZATION_LEVEL=-Onone');
  expect(rawWorkflow).toContain('GCC_OPTIMIZATION_LEVEL=0');
  expect(rawWorkflow).toContain('SWIFT_COMPILATION_MODE=singlefile');
  expect(rawWorkflow).toContain('DEBUG_INFORMATION_FORMAT=dwarf');

  const testflight = readText('.github/actions/mobile-release/testflight.sh');
  expect(testflight).toContain('-configuration Release');
  expect(testflight).not.toContain('SWIFT_OPTIMIZATION_LEVEL=-Onone');
});

test('TestFlight-only dispatch skips Android and Play promotion', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/deploy-mobile.yml')
  );
  expect(
    valueAt(
      workflow,
      'on',
      'workflow_dispatch',
      'inputs',
      'testflight_only',
      'default'
    )
  ).toBe(false);
  expect(valueAt(workflow, 'on', 'pull_request')).toBeUndefined();
  expect(valueAt(workflow, 'jobs', 'mobile-android', 'if')).toBe(
    '${{ !inputs.testflight_only && !inputs.promote_play_version_code }}'
  );
  expect(valueAt(workflow, 'jobs', 'mobile-play', 'needs')).toBe(
    'mobile-android'
  );
  expect(valueAt(workflow, 'jobs', 'mobile-play-promote', 'if')).toContain(
    '!inputs.testflight_only'
  );
  expect(
    valueAt(workflow, 'jobs', 'mobile-testflight', 'needs')
  ).toBeUndefined();
});

test('only a guest dispatch builds and runs the isolated iOS journey', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml')
  );
  const input = valueAt(
    workflow,
    'on',
    'workflow_dispatch',
    'inputs',
    'guest_lessons'
  );
  expect(valueAt(input, 'type')).toBe('boolean');
  expect(valueAt(input, 'default')).toBe(false);
  const job = valueAt(workflow, 'jobs', 'mobile-ios');
  expect(valueAt(job, 'env', 'GUEST_LESSONS')).toBe(
    "${{ github.event_name == 'workflow_dispatch' && inputs.guest_lessons }}"
  );
  const steps = valueAt(job, 'steps');
  if (!Array.isArray(steps)) throw new Error('Missing iOS steps');
  const step = (id: string) =>
    steps.find((s: unknown) => valueAt(s, 'id') === id);
  expect(valueAt(step('ios_prepare'), 'with', 'api-origin')).toBe(
    'https://127.0.0.1:18443'
  );
  expect(steps.indexOf(step('ios_prepare'))).toBeLessThan(
    steps.indexOf(step('ios_build'))
  );
  for (const id of ['ios_cache', 'ios_cache_save', 'ios_coverage'])
    expect(valueAt(step(id), 'if')).toContain("env.GUEST_LESSONS != 'true'");
  const guestBranch = (run: string) =>
    run
      .split('if [[ "$GUEST_LESSONS" == true ]]; then')[1]
      ?.split(/\n(?:else|fi)\n/)[0] ?? '';
  const build = String(valueAt(step('ios_build'), 'run'));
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
  const guest = guestBranch(String(valueAt(step('simulator'), 'run')));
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
  const report = String(valueAt(evidence, 'run'));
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
  const journey = {
    testIdentifier: 'GuestLessonsTests/testOfflineGuestLessons()',
    attachments,
  };
  expect(guestLessonScreenshots(summary, [journey]).size).toBe(30);
  for (const changed of [
    { totalTestCount: 0 },
    { totalTestCount: 2 },
    { passedTests: 0 },
    { failedTests: 1 },
    { result: 'Failed' },
  ])
    expect(() =>
      guestLessonScreenshots({ ...summary, ...changed }, [journey])
    ).toThrow();
  expect(() =>
    guestLessonScreenshots(summary, [
      { ...journey, testIdentifier: 'Another/testElse()' },
    ])
  ).toThrow();
  expect(() =>
    guestLessonScreenshots(summary, [
      { ...journey, attachments: attachments.slice(1) },
    ])
  ).toThrow('numberlink-menu');
  for (const change of [
    { suggestedHumanReadableName: 'numberlink-first-lesson.png' },
    { exportedFileName: 'numberlink-first-lesson.png' },
    { exportedFileName: '../other.png' },
    { isAssociatedWithFailure: true },
  ]) {
    const altered = [{ ...attachments[0], ...change }, ...attachments.slice(1)];
    expect(() =>
      guestLessonScreenshots(summary, [{ ...journey, attachments: altered }])
    ).toThrow();
  }
});

test('iOS preserves phase diagnostics when simulator work times out', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml')
  );
  const job = valueAt(workflow, 'jobs', 'mobile-ios');
  const steps = valueAt(job, 'steps');
  if (!Array.isArray(steps)) throw new Error('Missing iOS steps');
  const simulator = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'simulator'
  );
  expect(valueAt(simulator, 'timeout-minutes')).toBe(
    '${{ fromJSON(steps.ios_budget.outputs.minutes) }}'
  );
  const preparation = steps.filter((step: unknown) =>
    ['ios_prepare', 'ios_cache'].includes(String(valueAt(step, 'id')))
  );
  expect(preparation).toHaveLength(2);
  for (const step of preparation) {
    expect(valueAt(step, 'timeout-minutes')).toBeGreaterThan(0);
  }
  const [phases, upload] = steps.filter(
    (step: unknown) => valueAt(step, 'if') === 'always()'
  );
  expect(valueAt(phases, 'with', 'path')).toBe(
    '${{ runner.temp }}/ios-phases.log'
  );
  expect(valueAt(upload, 'with', 'path')).toContain('mobile.xcresult');
  expect(valueAt(upload, 'with', 'path')).toContain('oauth.xcresult');
  expect(valueAt(upload, 'with', 'path')).toContain(
    '${{ runner.temp }}/ios-guest'
  );
});

test('iOS saves its build cache before simulator tests and recovers a lost simulator', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml')
  );
  const job = valueAt(workflow, 'jobs', 'mobile-ios');
  const steps = valueAt(job, 'steps');
  if (!Array.isArray(steps)) throw new Error('Missing iOS steps');
  const find = (predicate: (step: unknown) => boolean) =>
    steps.findIndex(predicate);
  const restore = find((step) => valueAt(step, 'id') === 'ios_cache');
  const build = find((step) => valueAt(step, 'id') === 'ios_build');
  const save = find((step) =>
    String(valueAt(step, 'uses')).startsWith('actions/cache/save@')
  );
  const simulator = find((step) => valueAt(step, 'id') === 'simulator');
  expect(String(valueAt(steps[restore], 'uses'))).toMatch(
    /^actions\/cache\/restore@/
  );
  expect(build).toBeGreaterThan(restore);
  expect(save).toBeGreaterThan(build);
  expect(simulator).toBeGreaterThan(save);
  expect(valueAt(steps[build], 'timeout-minutes')).toBeGreaterThan(0);
  expect(valueAt(steps[save], 'timeout-minutes')).toBeLessThanOrEqual(3);
  expect(String(valueAt(steps[save], 'if'))).toContain(
    "steps.ios_cache.outputs.cache-hit != 'true'"
  );
  expect(valueAt(steps[save], 'with', 'key')).toBe(
    valueAt(steps[restore], 'with', 'key')
  );
  for (const step of steps.filter(
    (candidate: unknown) => valueAt(candidate, 'if') === 'always()'
  )) {
    expect(valueAt(step, 'timeout-minutes')).toBeLessThanOrEqual(3);
  }
  const budget = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'ios_budget'
  );
  expect(valueAt(job, 'timeout-minutes')).toBe(
    '${{ inputs.guest_lessons && 45 || 25 }}'
  );
  expect(valueAt(budget, 'env', 'JOB_MINUTES')).toBe(
    valueAt(job, 'timeout-minutes')
  );
  expect(String(valueAt(budget, 'run'))).toContain('(JOB_MINUTES - 5) * 60');

  const buildScript = String(valueAt(steps[build], 'run'));
  expect(buildScript).toContain('generic/platform=iOS Simulator');
  expect(buildScript).toContain('ARCHS=arm64');
  expect(buildScript).not.toContain('simctl boot');

  const simScript = String(valueAt(steps[simulator], 'run'));
  expect(simScript).toContain('ensure_simulator()');
  expect(simScript).toContain('com.apple.CoreSimulator.CoreSimulatorService');
  expect(simScript.match(/^ensure_simulator$/gm)).toHaveLength(2);
  expect(simScript).toContain('trap cleanup EXIT');
});

test('iOS stops a stuck simulator phase itself and keeps its output', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml')
  );
  const steps = valueAt(workflow, 'jobs', 'mobile-ios', 'steps');
  if (!Array.isArray(steps)) throw new Error('Missing iOS steps');
  const budget = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'ios_budget'
  );
  const simulator = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'simulator'
  );
  expect(String(valueAt(budget, 'run'))).toContain('"seconds=');
  expect(valueAt(simulator, 'env', 'STEP_SECONDS')).toBe(
    '${{ steps.ios_budget.outputs.seconds }}'
  );
  const script = String(valueAt(simulator, 'run'));
  expect(script).toContain('step_deadline=');
  expect(script).toContain('bounded()');
  expect(script).toContain(
    'bounded 480 "boot simulator" xcrun simctl bootstatus'
  );
  expect(script).toContain('bounded "$cap" "xcodebuild test" xcodebuild');
  expect(script).not.toMatch(/^\s*xcrun simctl bootstatus/m);
  expect(script).toMatch(
    /^\s*run_tests \d+ -retry-tests-on-failure -test-iterations 2 -skip-testing/m
  );
  expect(script).toMatch(/^\s*run_tests \d+ -only-testing/m);
  expect(script).toContain('output tail');
  const start = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'ios_start'
  );
  expect(String(valueAt(start, 'run'))).toContain('vm.loadavg');
});

test('iOS simulator tests run on macos-26 with Xcode 26.6 and TestFlight archives on a hosted Mac', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml')
  );
  expect(valueAt(workflow, 'jobs', 'mobile-ios', 'runs-on')).toBe('macos-26');
  const release = readYamlFixture(
    join(ROOT, '.github/workflows/deploy-mobile.yml')
  );
  expect(valueAt(release, 'jobs', 'mobile-testflight', 'runs-on')).toBe(
    'macos-26'
  );
  const steps = valueAt(workflow, 'jobs', 'mobile-ios', 'steps');
  if (!Array.isArray(steps)) throw new Error('Missing iOS steps');
  const cacheRestore = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'ios_cache'
  );
  const build = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'ios_build'
  );
  const simulator = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'simulator'
  );
  expect(String(valueAt(cacheRestore, 'with', 'key'))).toContain('macos26');
  expect(valueAt(build, 'env', 'DEVELOPER_DIR')).toBe(
    '/Applications/Xcode_26.6.app/Contents/Developer'
  );
  expect(String(valueAt(build, 'run'))).toContain(
    'button[data-component="SocialSignInButton"][data-provider="google"]'
  );
  expect(valueAt(simulator, 'env', 'DEVELOPER_DIR')).toBe(
    '/Applications/Xcode_26.6.app/Contents/Developer'
  );
  expect(String(valueAt(simulator, 'run'))).toContain('iOS-26-');
  for (const step of [build, simulator])
    expect(String(valueAt(step, 'run'))).toContain('-enableCodeCoverage YES');
  const report = steps.find(
    (step: unknown) => valueAt(step, 'id') === 'ios_coverage'
  );
  expect(valueAt(report, 'env', 'DEVELOPER_DIR')).toBe(
    valueAt(build, 'env', 'DEVELOPER_DIR')
  );
  expect(valueAt(report, 'working-directory')).toBe('apps/client/ios/App');
  const script = String(valueAt(report, 'run'));
  expect(script).toContain('for suite in mobile oauth');
  expect(script).toContain('xcrun xccov view --report --json');
  expect(script).toContain('swift-coverage.ts" --xcode');
  const results = steps.find((step: unknown) =>
    String(valueAt(step, 'with', 'name')).startsWith('ios-tests-')
  );
  expect(String(valueAt(results, 'with', 'path'))).toContain(
    '*-swift-coverage.json'
  );
});

test('mobile:play can sign independently and rejects incomplete credential groups', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/deploy-mobile.yml')
  );
  const steps = valueAt(workflow, 'jobs', 'mobile-play', 'steps');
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
});

test('Numberlink Android runs on schedule and on demand, never on a PR', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml')
  );
  const drag = valueAt(workflow, 'jobs', 'mobile-android-drag');
  expect(drag).toBeDefined();
  expect(valueAt(workflow, 'on', 'push')).toBeUndefined();
  expect(valueAt(drag, 'if')).toBe('${{ !inputs.guest_lessons }}');
  expect(valueAt(drag, 'concurrency')).toEqual({
    group: 'mobile-android-drag-${{ github.ref }}',
    'cancel-in-progress': false,
  });
  expect(valueAt(drag, 'permissions')).toBeUndefined();
});

test('scheduled iOS tests cannot publish to either store', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml')
  );
  expect(valueAt(workflow, 'on', 'schedule')).toEqual([
    { cron: '7 */6 * * *' },
  ]);
  expect(valueAt(workflow, 'jobs', 'mobile-ios', 'if')).toBeUndefined();
  const release = readYamlFixture(
    join(ROOT, '.github/workflows/deploy-mobile.yml')
  );
  expect(valueAt(release, 'on', 'schedule')).toBeUndefined();
  for (const job of [
    'mobile-play',
    'mobile-testflight',
    'mobile-play-promote',
  ]) {
    expect(valueAt(workflow, 'jobs', job)).toBeUndefined();
    expect(valueAt(release, 'jobs', job, 'if')).toContain(
      "github.ref == 'refs/heads/main'"
    );
  }
  expect(valueAt(release, 'jobs', 'mobile-play-promote', 'if')).toContain(
    "github.event_name == 'workflow_dispatch'"
  );
});
