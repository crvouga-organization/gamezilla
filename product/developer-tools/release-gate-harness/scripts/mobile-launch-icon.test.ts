import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../../../..');

function readText(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), 'utf8');
}

test('launch icon variants are pre-bundled and switchable at runtime', () => {
  const manifest = readText(
    'apps/client/android/app/src/main/AndroidManifest.xml'
  );
  for (const alias of [
    'LaunchAliasViolet',
    'LaunchAliasInk',
    'LaunchAliasPaper',
  ])
    expect(manifest).toContain(alias);
  expect(manifest).toContain('android:icon="@mipmap/ic_launcher_ink"');
  expect(manifest).toContain('android:icon="@mipmap/ic_launcher_paper"');
  const pbxproj = readText('apps/client/ios/App/App.xcodeproj/project.pbxproj');
  expect(pbxproj).toContain('ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES');
  expect(pbxproj).toContain('AppIcon-ink');
  expect(pbxproj).toContain('AppIcon-paper');
  expect(pbxproj).toContain('launch-icon-plugin.swift');
  expect(
    readText('apps/client/ios/App/App/launch-icon-plugin.swift')
  ).toContain('setAlternateIconName');
  expect(
    readText(
      'apps/client/android/app/src/main/java/app/product/mobile/LaunchIconPlugin.java'
    )
  ).toContain('setComponentEnabledSetting');
  const constant = readText('apps/client/src/launch-icon.ts');
  expect(constant).toMatch(
    /LAUNCH_ICON_VARIANT: LaunchIconVariant = '(violet|ink|paper)'/
  );
});
