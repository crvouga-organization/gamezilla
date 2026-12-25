// @io-wall-ok environment network process
import path from 'node:path';
import type { SoundThemeId } from '@platform/sounds-shared/sound-presets';
import {
  type ReconcileMode,
  type ReconcileResult,
  type ReconcileScope,
  reconcileSounds,
} from './reconciler';
import { createSfxMintProvider } from './sfxmint-adapter';

type MutableCliState = {
  json: boolean;
  offline: boolean;
  cue?: string;
  theme?: SoundThemeId;
  game?: string;
  replace?: { readonly cue: string; readonly slot: number };
  downloadBudget?: number;
};

function parseReplaceFlag(value: string): {
  readonly cue: string;
  readonly slot: number;
} {
  const slash = value.lastIndexOf('/');
  if (slash <= 0) {
    throw new Error(
      `Invalid --replace "${value}". Expected "<soundId>/<slot>" (e.g. tabletop.oak.place/3).`
    );
  }
  const cue = value.slice(0, slash);
  const slot = Number(value.slice(slash + 1));
  if (!Number.isInteger(slot) || slot < 1) {
    throw new Error(`Invalid slot in --replace "${value}".`);
  }
  return { cue, slot };
}

function parseMode(arg: string | undefined): ReconcileMode {
  if (arg === 'plan' || arg === 'warm' || arg === 'check') return arg;
  throw new Error('Usage: sounds-cli <plan|warm|check> [options]');
}

function splitFlag(
  arg: string,
  next: string | undefined
): {
  readonly name: string;
  readonly value: string | undefined;
  readonly consumedNext: boolean;
} {
  const eq = arg.indexOf('=');
  if (eq >= 0) {
    return {
      name: arg.slice(0, eq),
      value: arg.slice(eq + 1),
      consumedNext: false,
    };
  }
  return { name: arg, value: next, consumedNext: true };
}

function applyValueFlag(
  state: MutableCliState,
  name: string,
  value: string
): boolean {
  switch (name) {
    case '--cue':
      state.cue = value;
      return true;
    case '--game':
      state.game = value;
      return true;
    case '--theme':
      if (value === 'dark' || value === 'light') state.theme = value;
      return true;
    case '--replace':
      state.replace = parseReplaceFlag(value);
      return true;
    case '--budget': {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) state.downloadBudget = parsed;
      return true;
    }
    default:
      return false;
  }
}

function applyFlag(
  state: MutableCliState,
  arg: string,
  next: string | undefined
): boolean {
  if (arg === '--json') {
    state.json = true;
    return false;
  }
  if (arg === '--offline') {
    state.offline = true;
    return false;
  }
  const { name, value, consumedNext } = splitFlag(arg, next);
  if (value === undefined) return false;
  return applyValueFlag(state, name, value) ? consumedNext : false;
}

function parseCliArgs(argv: readonly string[]): {
  readonly mode: ReconcileMode;
  readonly json: boolean;
  readonly scope: ReconcileScope;
} {
  const mode = parseMode(argv[0]);
  const state: MutableCliState = { json: false, offline: false };
  let skipNext = false;
  for (let i = 1; i < argv.length; i += 1) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    skipNext = applyFlag(state, argv[i] ?? '', argv[i + 1]);
  }
  return {
    mode,
    json: state.json,
    scope: {
      ...(state.cue === undefined ? {} : { cue: state.cue }),
      ...(state.theme === undefined ? {} : { theme: state.theme }),
      ...(state.game === undefined ? {} : { game: state.game }),
      ...(state.replace === undefined ? {} : { replace: state.replace }),
      ...(state.downloadBudget === undefined
        ? {}
        : { downloadBudget: state.downloadBudget }),
      ...(state.offline ? { offline: true } : {}),
    },
  };
}

function formatTextReport(result: ReconcileResult): string {
  const s = result.summary;
  const lines: string[] = [
    `sounds:${result.mode} ${result.ok ? 'OK' : 'FAILED'} — slots=${String(s.requiredSlots)} shared=${String(s.sharedBindings)} reused=${String(s.reused)} local=${String(s.localMatches)} reprocessed=${String(s.reprocessed)} downloads=${String(s.remoteDownloads)} unresolved=${String(s.unresolvedSlots)} maxSearches=${String(s.maxRemoteSearches)} maxDownloads=${String(s.maxRemoteDownloads)} requests=${String(s.providerRequests)} committed=${String(s.committedBytes)}B shipping=${String(s.shippingBytes)}B`,
  ];
  for (const issue of result.issues) {
    const target =
      issue.cue === undefined
        ? issue.path
        : issue.slot === undefined
          ? issue.cue
          : `${issue.cue}/${String(issue.slot)}`;
    lines.push(
      `  [${issue.outcome.toUpperCase()}] ${issue.code} (${target}): ${issue.reason} -> ${issue.next}`
    );
  }
  if (result.wroteFiles.length > 0) {
    lines.push(`  wrote: ${result.wroteFiles.join(', ')}`);
  }
  return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
  const parsed = parseCliArgs(process.argv.slice(2));
  const rootDir = path.resolve(
    import.meta.dir,
    '../../../../platform/sounds/sounds-shared'
  );
  const sfxMint =
    parsed.mode === 'warm' && parsed.scope.offline !== true
      ? createSfxMintProvider({ fetchImpl: (url, init) => fetch(url, init) })
      : undefined;
  const apiKey = process.env['SFXMINT_API_KEY'];
  const result = await reconcileSounds({
    mode: parsed.mode,
    scope: parsed.scope,
    deps: {
      rootDir,
      ...(sfxMint === undefined ? {} : { sfxMint }),
      ...(apiKey === undefined ? {} : { apiKey }),
    },
  });
  const output = parsed.json
    ? `${JSON.stringify(result, null, 2)}\n`
    : formatTextReport(result);
  process.stdout.write(output);
  if (!result.ok) process.exitCode = 1;
}

if (import.meta.main) {
  await main();
}
