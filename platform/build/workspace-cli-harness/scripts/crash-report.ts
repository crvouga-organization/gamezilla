import { arrayOf, type GuardedType, isString, objectOf } from './checked-shape';

const FRAME = /^([\w.-]{1,120}\.m?js):(\d{1,7}):(\d{1,8})$/;
const TITLE = /^Automatic crash: ([\w .,'-]{1,120})$/;
const VERSION = /\/commit\/([a-f0-9]{40})\)/;
const FIRST_PARTY = /^(?:apps|platform|product)\/[\w./@-]+\.tsx?$/;
const MARKER = /<!-- crash-signature ([a-f0-9]{64}) -->/;
const BASE64 =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const SIGNATURE_FRAMES = 2;
const SHOWN_FRAMES = 8;
const MAX_CODE = 160;

type Frame = {
  readonly file: string;
  readonly line: number;
  readonly column: number;
};
export type Crash = {
  readonly error: string;
  readonly version: string;
  readonly frames: readonly Frame[];
};
export type Place = {
  readonly path: string;
  readonly line: number;
  readonly code: string;
};

/** Reads only the parts of a report that match a strict shape. */
export function readCrash(body: string): Crash | undefined {
  const lines = (/```text\n([\s\S]*?)\n```/.exec(body)?.[1] ?? '').split('\n');
  const error = TITLE.exec(lines[0] ?? '')?.[1];
  const version = VERSION.exec(body)?.[1];
  if (!error || !version) return undefined;
  const frames: Frame[] = [];
  for (const text of lines.slice(1)) {
    if (text.startsWith('Caused by ')) break;
    const [, file, line, column] = FRAME.exec(text) ?? [];
    if (file) frames.push({ file, line: Number(line), column: Number(column) });
  }
  return { error, version, frames };
}

export const isChunkMap = objectOf({
  mappings: isString,
  sources: arrayOf(isString),
});
type ChunkMap = GuardedType<typeof isChunkMap>;

function decode(segment: string): readonly number[] {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = BASE64.indexOf(char);
    if (digit < 0) throw new Error('Malformed source map');
    value += (digit & 31) * 2 ** shift;
    shift += 5;
    if (digit & 32) continue;
    values.push(value % 2 === 1 ? -Math.floor(value / 2) : value / 2);
    value = 0;
    shift = 0;
  }
  return values;
}

function* segmentsOf(mappings: string) {
  let source = 0;
  let sourceLine = 0;
  for (const [index, row] of mappings.split(';').entries()) {
    let column = 0;
    for (const segment of row ? row.split(',') : []) {
      const [columns = 0, sources, lines = 0] = decode(segment);
      column += columns;
      source += sources ?? 0;
      sourceLine += lines;
      yield {
        line: index + 1,
        column: column + 1,
        source: sources === undefined ? undefined : source,
        sourceLine: sourceLine + 1,
      };
    }
  }
}

/** The source position of a frame. Stack lines and columns count from 1. */
export function sourceOf(map: ChunkMap, frame: Frame) {
  let found: { path: string; line: number } | undefined;
  for (const { line, column, source, sourceLine } of segmentsOf(map.mappings)) {
    if (line > frame.line) break;
    if (line < frame.line || column > frame.column) continue;
    const path = source === undefined ? undefined : map.sources[source];
    found = path === undefined ? undefined : { path, line: sourceLine };
  }
  return found;
}

export function firstParty(path: string): boolean {
  return FIRST_PARTY.test(path) && !path.split('/').includes('..');
}

export function shortCode(line: string | undefined): string {
  return (line ?? '').trim().replaceAll('`', "'").slice(0, MAX_CODE);
}

/**
 * The same crash keeps its signature when other lines of the file move, since
 * it is named by the failing code and not by line numbers.
 */
export function signatureOf(
  crash: Crash,
  places: readonly Place[]
): string | undefined {
  const named = places.filter(({ code }) => code).slice(0, SIGNATURE_FRAMES);
  if (named.length === 0) return undefined;
  return new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify([crash.error, named.map(({ path, code }) => [path, code])])
    )
    .digest('hex');
}

export function signatureIn(body: string | null): string | undefined {
  return MARKER.exec(body ?? '')?.[1];
}

export type Suspect = { readonly sha: string; readonly title: string };

export function readableReport(
  body: string,
  {
    crash,
    places,
    signature,
    suspects,
    repository,
  }: {
    readonly crash: Crash;
    readonly places: readonly Place[];
    readonly signature: string;
    readonly suspects: readonly Suspect[];
    readonly repository: string;
  }
): { readonly title: string; readonly body: string } | undefined {
  const [top] = places;
  if (!top || signatureIn(body)) return undefined;
  const root = `https://github.com/${repository}`;
  const section = [
    `<!-- crash-signature ${signature} -->`,
    '**Where it broke**',
    '',
    ...places
      .slice(0, SHOWN_FRAMES)
      .map(
        ({ path, line, code }) =>
          `1. [${path}:${String(line)}](${root}/blob/${crash.version}/${path}#L${String(line)})${code ? ` \`${code}\`` : ''}`
      ),
    '',
    ...(suspects.length
      ? [
          '**Latest changes to that file in the crashing version**',
          '',
          ...suspects.map(
            ({ sha, title }) =>
              `- [\`${sha.slice(0, 10)}\`](${root}/commit/${sha}) ${shortCode(title).replace(/[<>@]/g, ' ')}`
          ),
          '',
        ]
      : []),
  ].join('\n');
  // The first line names the report and has to stay first.
  const end = body.indexOf('\n');
  const first = end < 0 ? body : body.slice(0, end);
  const file = top.path.split('/').at(-1) ?? top.path;
  return {
    title: `Feedback: Automatic crash: ${crash.error} in ${file}:${String(top.line)}`,
    body: `${first}\n\n${section}${end < 0 ? '' : body.slice(end)}`,
  };
}

export type KnownCrash = {
  readonly number: number;
  readonly state: string;
  readonly closed_at: string | null;
  readonly state_reason?: string | null | undefined;
  readonly body: string | null;
};

/**
 * An open issue for the same crash, or one that was fixed after the crashing
 * version was made. A crash in a later version is a new issue.
 */
export function sameCrash(
  known: readonly KnownCrash[],
  {
    number,
    signature,
    builtAt,
  }: {
    readonly number: number;
    readonly signature: string;
    readonly builtAt: number;
  }
): KnownCrash | undefined {
  const same = known
    .filter(
      (issue) =>
        issue.number !== number && signatureIn(issue.body) === signature
    )
    .sort((a, b) => a.number - b.number);
  return (
    same.find((issue) => issue.state === 'open' && issue.number < number) ??
    same.find(
      (issue) =>
        issue.state === 'closed' &&
        issue.state_reason === 'completed' &&
        issue.closed_at !== null &&
        Date.parse(issue.closed_at) > builtAt
    )
  );
}
