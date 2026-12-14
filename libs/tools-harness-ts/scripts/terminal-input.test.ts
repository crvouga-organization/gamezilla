import { expect, test } from 'bun:test';
import { terminalViolations } from './terminal-input';

test('setup entry points cannot collect human input on a terminal', () => {
  for (const [path, text] of [
    ['scripts/browser.ts', 'Bun.spawn(["xdg-open",url])'],
    ['scripts/db.ts', 'CALL start_ui_server();'],
    ['scripts/setup.ts', 'import {select} from "@clack/prompts"'],
    ['scripts/auth.ts', 'process.stdin.setRawMode(true)'],
    ['src/util.ts', 'confirm("Continue?")'],
    ['scripts/setup.ts', 'Bun.spawn(["gh", "auth", "login"])'],
    ['scripts/setup.ts', 'for await (const line of process.stdin) {}'],
    ['src/util.ts', 'readFileSync(0, "utf8")'],
    ['package.json', '{"scripts":{"ask":"read answer"}}'],
    ['scripts/key.js', 'const value = prompt("Key")'],
    ['scripts/config.mts', 'await rl.question("Value")'],
    ['scripts/cli.ts', 'createInterface({input: process.stdin})'],
    ['tools/setup.sh', 'read -rsp "Password" key'],
    ['mise-tasks/start', 'gh auth login --web'],
    ['package.json', '{"scripts":{"login":"turbo login"}}'],
    ['scripts/run.py', 'getpass("Password")'],
    ['install.ps1', 'Read-Host "Token"'],
  ] as const)
    expect(terminalViolations(path, text)).toHaveLength(1);
});

test('piped machine data and native HTML inputs remain available', () => {
  for (const [path, text] of [
    ['scripts/key.ts', "if(args.includes('--stdin')) await Bun.stdin.text()"],
    ['scripts/command.ts', 'createInterface({input: child.stdout})'],
    ['scripts/form.ts', '<input type="password" name="token">'],
    ['scripts/auth.ts', 'gh auth login --with-token'],
    ['scripts/check.sh', 'read -r -a tools <<< "$TOOLS"'],
  ] as const)
    expect(terminalViolations(path, text)).toEqual([]);
});

test('Tools owns the only web launcher and report modules cannot import siblings', () => {
  const server = "import {serveSetup} from '@pkgs/os-server-ts/setup-web'";
  expect(terminalViolations('tools.ts', server)).toEqual([]);
  expect(terminalViolations('scripts/another.ts', server)).toHaveLength(1);
  const file = 'libs/tools-harness-ts/scripts/tools/one.ts';
  expect(terminalViolations(file, "import other from './other'")).toHaveLength(
    1
  );
  expect(terminalViolations(file, "await import('./other')")).toHaveLength(1);
  expect(
    terminalViolations(file, "import {report} from '../tool-reports'")
  ).toEqual([]);
});

test('Tools and product UI cannot import one another or revive the previous styles', () => {
  for (const [path, source] of [
    [
      'tools-ui/main.tsx',
      "import {Button} from '@pkgs/ui-root-client-ts/button'",
    ],
    ['tools-ui/main.tsx', "import React from 'solid-js'"],
    ['tools-ui/upload.tsx', '<input type="file" />'],
    ['tools-ui/main.tsx', '<button>Save</button>'],
    ['tools-ui/main.tsx', '<div style={{color:"red"}} />'],
    ['tools-ui/main.tsx', "import '../../apps/product-client-ts/src/main'"],
    [
      'tools-ui/styles.css',
      '@import "../pkgs/tailwind-shared-ts/src/tailwind.css";',
    ],
    ['tools-ui/styles.css', 'button { color: red }'],
    [
      'apps/product-client-ts/src/main.tsx',
      "import {Card} from '@heroui/react'",
    ],
    ['apps/product-client-ts/package.json', '{"dependencies":{"react":"19"}}'],
    [
      'pkgs/ui-root-client-ts/src/theme.css',
      '@source "../../../tools-ui/*.tsx";',
    ],
    [
      'libs/example-client-ts/src/main.ts',
      "await import('../../../tools-ui/main')",
    ],
    ['tools-ui/main.tsx', "import 'bulma/css/bulma.css'"],
  ] as const)
    expect(terminalViolations(path, source)).toHaveLength(1);
  expect(
    terminalViolations(
      'tools-ui/main.tsx',
      "import {Button} from '@heroui/react'"
    )
  ).toEqual([]);
  expect(
    terminalViolations(
      'apps/product-client-ts/src/main.tsx',
      "import {render} from 'solid-js/web'"
    )
  ).toEqual([]);
});
