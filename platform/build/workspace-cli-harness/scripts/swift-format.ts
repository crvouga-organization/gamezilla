#!/usr/bin/env bun
// @io-wall-ok process
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { DESIGN_SYSTEM_PACKAGES } from './design-vocabulary';
import {
  resolveSwift,
  type SwiftInvocation,
  ToolchainError,
  withToolchain,
} from './native-toolchain';
import { spawnInherit } from './swift-task';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

const SWIFT_CONTROL =
  /^(?:Text|Label|Button|Menu|VStack|HStack|ZStack|LazyVStack|LazyHStack|LazyVGrid|LazyHGrid|Grid|List|Form|GroupBox|ScrollView|NavigationStack|NavigationSplitView|TabView|Spacer|Divider|Image|Color|Font|LinearGradient|RadialGradient|AngularGradient|Canvas|Rectangle|RoundedRectangle|Circle|GeometryReader|ViewThatFits|Toggle|Stepper|Picker|TextField|SecureField|TextEditor|ProgressView|Alert|UI[A-Z]\w*|NSView|NSButton|WKWebView)$/;
const SWIFT_PRESENTATION =
  /^(?:font|fontWeight|foregroundStyle|foregroundColor|background|backgroundStyle|overlay|padding|frame|fixedSize|scaledToFit|scaledToFill|resizable|position|offset|zIndex|shadow|opacity|tint|border|clipShape|cornerRadius|animation|transition|withAnimation|presentationDetents|popover|alert|sheet|fullScreenCover|confirmationDialog|buttonStyle|labelStyle|controlSize|listStyle|toolbar|scrollDisabled|scrollPosition|scrollIndicators|onTapGesture|gesture|keyboardShortcut|focused|focusable|accessibility\w*)$/;

export function swiftPresentationIssues(tree: string): string[] {
  const issues = new Set<string>();
  for (const line of tree.split('\n')) {
    if (
      !/^\s*\((?:unresolved_\w+_expr|type_\w+_ident|declref_expr)\b/.test(line)
    )
      continue;
    const name = /\b(?:field|name|id)="(\w+)"/.exec(line)?.[1];
    if (name && (SWIFT_CONTROL.test(name) || SWIFT_PRESENTATION.test(name)))
      issues.add(name);
  }
  return [...issues];
}

function checkNativePresentation(
  swift: SwiftInvocation,
  pkg: string,
  paths: readonly string[]
): boolean {
  if (DESIGN_SYSTEM_PACKAGES.has(pkg)) return true;
  let ok = true;
  for (const path of paths) {
    if (!path.startsWith(pkg + '/src/')) continue;
    const result = spawnSync(
      swift.command,
      [...swift.prefix, '-frontend', '-dump-parse', join(REPO_ROOT, path)],
      { env: swift.env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
    );
    if (result.status !== 0 || !result.stdout.includes('(source_file ')) {
      console.error(pkg, path, 'Swift syntax tree unavailable', result.stderr);
      ok = false;
      continue;
    }
    const issues = swiftPresentationIssues(result.stdout);
    if (issues.length) {
      console.error(
        pkg,
        path,
        'Use a semantic interface for',
        issues.join(', ')
      );
      ok = false;
    }
  }
  return ok;
}

export async function swiftFormatOk(
  pkg: string,
  paths: readonly string[]
): Promise<boolean> {
  if (paths.length === 0) return true;
  try {
    const swift = resolveSwift();
    const ok =
      (await spawnInherit(
        swift.command,
        [
          ...swift.prefix,
          'format',
          'lint',
          '--strict',
          '--parallel',
          ...paths.map((path) => join(REPO_ROOT, path)),
        ],
        swift.env
      )) === 0;
    if (!ok)
      console.error(
        `${pkg}: Swift is formatted by \`swift format\` — run \`bun run fmt:swift\``
      );
    return ok && checkNativePresentation(swift, pkg, paths);
  } catch (error) {
    if (!(error instanceof ToolchainError)) throw error;
    console.error(`${pkg}: swift format: ${error.message}`);
    return false;
  }
}

function trackedSwift(): readonly string[] {
  const listed = spawnSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      '*.swift',
    ],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }
  );
  return listed.stdout.split('\0').filter((path) => path.length > 0);
}

if (import.meta.main)
  await withToolchain('fmt:swift', async () => {
    const files = trackedSwift().map((path) => join(REPO_ROOT, path));
    if (files.length === 0) return 0;
    const swift = resolveSwift();
    return spawnInherit(
      swift.command,
      [
        ...swift.prefix,
        'format',
        'format',
        '--in-place',
        '--parallel',
        ...files,
      ],
      swift.env
    );
  });
