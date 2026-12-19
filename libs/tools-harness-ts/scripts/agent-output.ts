// @io-wall-ok process
import { spawnSync } from 'node:child_process';
import { parseArgs, stripVTControlCharacters } from 'node:util';

const flag = { type: 'boolean' } as const;
const value = { type: 'string' } as const;

function numberOption(input: string | undefined, fallback: number, min = 1) {
  const n = input === undefined ? fallback : Number(input);
  if (!Number.isSafeInteger(n) || n < min || n > 10000000)
    throw new Error(`Expected integer ${min}..10000000`);
  return n;
}

export function options(args: string[]) {
  const split = args.indexOf('--');
  const { values: v, positionals } = parseArgs({
    args: split < 0 ? args : args.slice(0, split),
    allowPositionals: true,
    options: {
      json: flag,
      raw: flag,
      verbose: flag,
      tests: flag,
      docs: flag,
      ast: flag,
      full: flag,
      help: flag,
      limit: value,
      offset: value,
      depth: value,
      bytes: value,
      tokens: value,
      path: value,
      dep: value,
      timeout: value,
      symbol: value,
    },
  });
  if (v.raw && v.json) throw new Error('Choose raw or JSON');
  const [cmd = 'help', ...terms] = positionals;
  if (split >= 0 && cmd !== 'run') throw new Error('Use -- only for run');
  return {
    ...v,
    cmd: v.help ? 'help' : cmd,
    query: terms.join(' '),
    argv: split < 0 ? [] : args.slice(split + 1),
    limit: numberOption(v.limit, v.verbose ? 100 : 30),
    offset: numberOption(v.offset, 0, 0),
    depth: numberOption(v.depth, 3, 0),
    bytes: Math.min(
      numberOption(v.bytes, v.verbose ? 32768 : 8192),
      numberOption(v.tokens, 2500000, 64) * 4
    ),
    timeout: numberOption(v.timeout, 120000),
  };
}
export type Options = ReturnType<typeof options>;
export type Report = { rows: string[]; code?: number; note?: string };

export function render({ rows, code = 0, note = '' }: Report, o: Options) {
  if (o.raw) return rows.join('\n') + '\n';
  const page: string[] = [];
  const start = Math.min(o.offset, rows.length);
  const encode = () => {
    const next = start + page.length;
    const more =
      next < rows.length ? `truncated: --offset ${next} or raise --bytes` : '';
    if (o.json)
      return (
        JSON.stringify({
          code,
          total: rows.length,
          offset: start,
          rows: page,
          ...(note ? { note } : {}),
          ...(more ? { more } : {}),
        }) + '\n'
      );
    return (
      [...page, note, more || (!rows.length ? `no results (exit ${code})` : '')]
        .filter(Boolean)
        .join('\n') + '\n'
    );
  };
  if (Buffer.byteLength(encode()) > o.bytes)
    throw new Error('Increase --bytes to fit metadata');
  for (const row of rows.slice(start, start + o.limit)) {
    page.push(row);
    if (Buffer.byteLength(encode()) > o.bytes) {
      page.pop();
      break;
    }
  }
  return encode();
}

const noise =
  /^\s*(?:\(pass\)|✓ |✔ |\$ |bun test v|Checked \d+ files? in |\d+ (?:pass|fail$|expect\()|Ran \d+ tests? across|Tasks:\s+\d+ successful|Cached:|Time:|\+ [@\w/-]+@|[\w./-]+\.test\.tsx?:$)/;
const diagnostic =
  /\b(?:warn(?:ing)?s?|errors?|fail(?:ed|ure)?|deprecated|panic|TS\d{4,})\b/i;

export function run(argv: string[], o: Options, cwd = '.'): Report {
  const [file, ...args] = argv;
  if (!file) throw new Error('run -- executable args...');
  const p = spawnSync(file, args, {
    cwd,
    encoding: 'utf8',
    timeout: o.timeout,
    stdio: o.raw ? 'inherit' : 'pipe',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (p.error)
    throw new Error(
      `${file}: ${p.error.message}. Check --timeout or use --raw`
    );
  const code = p.status ?? (p.signal === 'SIGTERM' ? 124 : 1);
  if (o.raw) return { rows: [], code };
  return summarize([p.stderr, p.stdout].join('\n'), file, code, o);
}
function summarize(text: string, file: string, code: number, o: Options) {
  const lines = stripVTControlCharacters(text).split(/\r?\n/).filter(Boolean);
  const rows = o.verbose
    ? lines
    : lines.filter(
        (line) =>
          (diagnostic.test(line) && line.trim() !== '0 fail') ||
          !noise.test(line)
      );
  const skipped = lines.length - rows.length;
  if (code && !o.verbose)
    rows.sort(
      (a, b) => Number(diagnostic.test(b)) - Number(diagnostic.test(a))
    );
  return {
    rows,
    code,
    note: `${file} exit ${code}${skipped ? ` (${skipped} routine lines omitted, --verbose)` : ''}`,
  };
}
