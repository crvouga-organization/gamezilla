// @io-wall-ok filesystem process environment
import { createHash } from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { threadId } from 'node:worker_threads';
import { slashPath } from '@platform/os-shared/slash-path';
import { LINGUI_SOLID_MACRO } from './lingui-scope';

const POSSIBLE_LINGUI_SOURCE =
  /@lingui\/|defineMessage|useLingui|\bi18n\s*\.\s*(?:_|t)\b|<Trans\b|\/\*i18n\*\//;

const CACHE_VERSION = 'v1';

type LinguiExtractedMessage = {
  id: string;
  message?: string;
  context?: string;
  origin?: [filename: string, line: number, column?: number];
  comment?: string;
  placeholders?: Record<string, string>;
};

export type LinguiExtractorContext = {
  readonly linguiConfig?: {
    readonly rootDir?: string;
    readonly sourceLocale?: string;
    readonly pseudoLocale?: unknown;
    readonly macro?: unknown;
    readonly extractorParserOptions?: unknown;
  };
  readonly sourceMaps?: unknown;
};

type LinguiMessageCallback = (message: LinguiExtractedMessage) => void;

export type LinguiExtractor<
  TCtx extends LinguiExtractorContext = LinguiExtractorContext,
> = {
  match(filename: string): boolean;
  extract(
    filename: string,
    code: string,
    onMessageExtracted: LinguiMessageCallback,
    ctx: TCtx
  ): Promise<void> | void;
};

type CacheRecord = {
  readonly hash: string;
  readonly messages: readonly LinguiExtractedMessage[];
};

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function configFingerprint(ctx: LinguiExtractorContext): string {
  const cfg = ctx.linguiConfig;
  return JSON.stringify({
    sourceLocale: cfg?.sourceLocale ?? '',
    pseudoLocale: cfg?.pseudoLocale ?? '',
    macro: cfg?.macro ?? null,
    extractorParserOptions: cfg?.extractorParserOptions ?? null,
  });
}

function cachePath(
  cacheDir: string,
  filename: string,
  rootDir: string | undefined
): string {
  const key =
    rootDir !== undefined && rootDir.length > 0
      ? slashPath(relative(rootDir, filename))
      : slashPath(filename);
  return join(cacheDir, `${sha256(key)}.json`);
}

function parseOrigin(
  value: unknown
): [filename: string, line: number, column?: number] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3)
    return null;
  const [file, line, column] = value;
  if (typeof file !== 'string' || typeof line !== 'number') return null;
  if (column === undefined) return [file, line];
  if (typeof column !== 'number') return null;
  return [file, line, column];
}

function parsePlaceholders(value: unknown): Record<string, string> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== 'string') return null;
    out[k] = v;
  }
  return out;
}

function optionalStringField(
  record: object,
  key: string
): string | undefined | null {
  if (!(key in record)) return undefined;
  const value: unknown = Reflect.get(record, key);
  if (value === undefined) return undefined;
  return typeof value === 'string' ? value : null;
}

function attachOptionalString(
  record: object,
  key: 'message' | 'context' | 'comment',
  out: LinguiExtractedMessage
): boolean {
  const value = optionalStringField(record, key);
  if (value === null) return false;
  if (value !== undefined) out[key] = value;
  return true;
}

function attachOptionalStructured(
  record: object,
  out: LinguiExtractedMessage
): boolean {
  const rawOrigin: unknown = Reflect.get(record, 'origin');
  if (rawOrigin !== undefined) {
    const origin = parseOrigin(rawOrigin);
    if (origin === null) return false;
    out.origin = origin;
  }
  const rawPlaceholders: unknown = Reflect.get(record, 'placeholders');
  if (rawPlaceholders !== undefined) {
    const placeholders = parsePlaceholders(rawPlaceholders);
    if (placeholders === null) return false;
    out.placeholders = placeholders;
  }
  return true;
}

function parseExtractedMessage(value: unknown): LinguiExtractedMessage | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null;
  const id: unknown = Reflect.get(value, 'id');
  if (typeof id !== 'string') return null;
  const out: LinguiExtractedMessage = { id };
  for (const key of ['message', 'context', 'comment'] as const) {
    if (!attachOptionalString(value, key, out)) return null;
  }
  return attachOptionalStructured(value, out) ? out : null;
}

function readCacheEntry(
  filePath: string,
  expectedHash: string
): readonly LinguiExtractedMessage[] | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('hash' in parsed) ||
      !('messages' in parsed) ||
      parsed.hash !== expectedHash ||
      !Array.isArray(parsed.messages)
    ) {
      return null;
    }
    const messages: LinguiExtractedMessage[] = [];
    for (const item of parsed.messages) {
      const msg = parseExtractedMessage(item);
      if (msg === null) return null;
      messages.push(msg);
    }
    return messages;
  } catch {
    return null;
  }
}

function writeCacheEntry(
  cacheDir: string,
  filePath: string,
  record: CacheRecord
): void {
  const temp = `${filePath}.${String(process.pid)}.${String(threadId)}.${record.hash.slice(0, 12)}.tmp`;
  try {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(temp, JSON.stringify(record));
    rmSync(filePath, { force: true });
    linkSync(temp, filePath);
  } catch {
    rmSync(temp, { force: true });
    return;
  }
  rmSync(temp, { force: true });
}

function configuredCacheDir(cacheDir: string | undefined): string | undefined {
  return cacheDir?.trim() || undefined;
}

export function createFastLinguiExtractor<
  TCtx extends LinguiExtractorContext = LinguiExtractorContext,
>(
  inner: LinguiExtractor<TCtx>,
  cacheDir: string | undefined = process.env['LINGUI_EXTRACT_CACHE_DIR']
): LinguiExtractor<TCtx> {
  const normalizedCacheDir = configuredCacheDir(cacheDir);
  let ensuredCacheDir = false;

  return {
    match(filename: string): boolean {
      return inner.match(filename);
    },
    async extract(
      filename: string,
      code: string,
      onMessageExtracted: LinguiMessageCallback,
      ctx: TCtx
    ): Promise<void> {
      if (
        !POSSIBLE_LINGUI_SOURCE.test(code) &&
        !code.includes(LINGUI_SOLID_MACRO)
      )
        return;
      if (normalizedCacheDir === undefined || ctx.sourceMaps !== undefined) {
        await inner.extract(filename, code, onMessageExtracted, ctx);
        return;
      }
      const hash = sha256(
        `${CACHE_VERSION}\0${configFingerprint(ctx)}\0${filename}\0${code}`
      );
      const entryPath = cachePath(
        normalizedCacheDir,
        filename,
        ctx.linguiConfig?.rootDir
      );
      const cached = readCacheEntry(entryPath, hash);
      if (cached !== null) {
        for (const message of cached) onMessageExtracted(message);
        return;
      }
      const messages: LinguiExtractedMessage[] = [];
      await inner.extract(
        filename,
        code,
        (message) => {
          messages.push(message);
          onMessageExtracted(message);
        },
        ctx
      );
      if (!ensuredCacheDir) {
        mkdirSync(normalizedCacheDir, { recursive: true });
        ensuredCacheDir = true;
      }
      writeCacheEntry(normalizedCacheDir, entryPath, { hash, messages });
    },
  };
}
