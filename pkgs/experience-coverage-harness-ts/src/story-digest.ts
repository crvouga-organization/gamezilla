// @io-wall-ok filesystem
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

const CHUNK = /(?<![\w.-])([\w.-]{1,120})-[\w-]{8}\.(js|css)(?![\w.-])/g;
const STORY_IMPORT =
  /"([^"\n]{1,300}\.stories\.tsx)":\(\)=>\w{1,4}\(\(\)=>import\(`\.\/([^`\n]{1,200})`\)/g;
const PRELOADS = /m\.f=\[[^\]]*\]/g;

type Chunk = {
  readonly sources: readonly string[];
  readonly uses: readonly string[];
};

const digestOf = (text: string): string => Bun.SHA256.hash(text, 'hex');

/** What went into a chunk. The bundler may order the same modules differently in each build. */
function chunkSources(path: string, text: string): readonly string[] {
  if (!existsSync(`${path}.map`))
    return [digestOf(text.replace(CHUNK, '$1.$2'))];
  const map: unknown = JSON.parse(readFileSync(`${path}.map`, 'utf8'));
  const contents: unknown =
    typeof map === 'object' && map !== null
      ? Reflect.get(map, 'sourcesContent')
      : undefined;
  if (!Array.isArray(contents) || contents.length === 0)
    return [digestOf(text.replace(CHUNK, '$1.$2'))];
  return contents.map((content) => digestOf(String(content)));
}

function reach(chunks: ReadonlyMap<string, Chunk>, from: readonly string[]) {
  const reached = new Set(from);
  for (const file of reached)
    for (const used of chunks.get(file)?.uses ?? []) reached.add(used);
  return reached;
}

/**
 * Names the exact source each story runs. A story whose own modules did not
 * change keeps its digest when another part of the product is rebuilt.
 */
export function storyDigests(
  storybookDir: string
): ReadonlyMap<string, string> {
  const assets = join(storybookDir, 'assets');
  const files = readdirSync(assets).filter((file) => /\.(js|css)$/.test(file));
  const names = new Set(files);
  const entry = files.find((file) => /^iframe-.*\.js$/.test(file));
  if (entry === undefined) throw new Error('Storybook has no preview entry');
  const chunks = new Map<string, Chunk>();
  const stories = new Map<string, string>();
  for (const file of files) {
    const path = join(assets, file);
    let text = readFileSync(path, 'utf8');
    const sources = chunkSources(path, text);
    if (file === entry) {
      for (const [, story = '', chunk = ''] of text.matchAll(STORY_IMPORT))
        stories.set(story, chunk);
      text = text.replace(STORY_IMPORT, '');
    }
    const code = text.replace(PRELOADS, '');
    const uses = new Set(code.match(CHUNK) ?? []);
    chunks.set(file, {
      sources,
      uses: [...uses].filter((name) => names.has(name)),
    });
  }
  assert.positiveInteger(stories.size, 'the preview entry must import stories');
  const page = readFileSync(join(storybookDir, 'iframe.html'), 'utf8').replace(
    /<(?:script|link)\b[^>]*assets\/[^>]*>/g,
    ''
  );
  const digests = new Map<string, string>();
  for (const [story, chunk] of stories) {
    const sources = new Set(
      [...reach(chunks, [entry, chunk])].flatMap(
        (file) => chunks.get(file)?.sources ?? []
      )
    );
    digests.set(story, digestOf([page, ...[...sources].sort()].join('\n')));
  }
  return digests;
}
