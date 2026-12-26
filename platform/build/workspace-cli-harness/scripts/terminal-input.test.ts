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
  const server = "import {serveSetup} from '@platform/os-server/setup-web'";
  expect(terminalViolations('apps/tools.ts', server)).toEqual([]);
  expect(terminalViolations('scripts/another.ts', server)).toHaveLength(1);
  const file = 'platform/build/workspace-cli-harness/scripts/tools/one.ts';
  expect(terminalViolations(file, "import other from './other'")).toHaveLength(
    1
  );
  expect(terminalViolations(file, "await import('./other')")).toHaveLength(1);
  expect(
    terminalViolations(file, "import {report} from '../tool-reports'")
  ).toEqual([]);
});
