// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { brokenLinks } from '@libs/competitive-intelligence-shared-ts/document-links';
import {
  manifestProblems,
  orphanedCaptures,
} from '@libs/competitive-intelligence-shared-ts/exploration-manifest';
import { knowledgeProblems } from '@libs/competitive-intelligence-shared-ts/knowledge-checks';
import type { Knowledge } from '@libs/competitive-intelligence-shared-ts/knowledge-model';
import {
  DOCS,
  type Page,
} from '@libs/competitive-intelligence-shared-ts/markdown-text';
import { overviewPages } from '@libs/competitive-intelligence-shared-ts/overview-pages';
import { recordPages } from '@libs/competitive-intelligence-shared-ts/record-pages';
import { loadManifests, uncanonicalFiles } from '../src/knowledge-store';
import {
  filesIn,
  readText,
  removeFile,
  writeAtomically,
} from '../src/repository-files';
import { CACHE, KNOWLEDGE, REPO, repositoryFacts } from './workspace';

export function allPages(knowledge: Knowledge): Page[] {
  return [...overviewPages(knowledge), ...recordPages(knowledge)];
}

export function integrityProblems(knowledge: Knowledge): string[] {
  const manifests = loadManifests(KNOWLEDGE);
  const owners = [
    { id: 'ours', evidence: knowledge.ours.evidence },
    ...knowledge.competitors,
  ];
  return [
    ...knowledgeProblems(knowledge, repositoryFacts()),
    ...uncanonicalFiles(KNOWLEDGE).map(
      (path) => `${path}: run bun run competitive format`
    ),
    ...manifests.flatMap(manifestProblems),
    ...owners.flatMap((owner) =>
      orphanedCaptures(
        owner,
        manifests.find((entry) => entry.competitor === owner.id)
      )
    ),
    ...documentationProblems(allPages(knowledge)),
  ];
}

export function documentationProblems(pages: readonly Page[]): string[] {
  const expected = new Set(pages.map((entry) => entry.path));
  const exists = (path: string): boolean =>
    !path.startsWith('docs/') || existsSync(join(REPO, path));
  return [
    ...pages
      .filter((entry) => readText(join(REPO, entry.path)) !== entry.text)
      .map((entry) => `${entry.path} is out of date`),
    ...filesIn(join(REPO, DOCS))
      .map((file) => `${DOCS}/${file.path}`)
      .filter((path) => path.endsWith('.md') && !expected.has(path))
      .map((path) => `${path} is not generated any more`),
    ...brokenLinks(pages, exists),
  ];
}

export function writeDocumentation(pages: readonly Page[]): string {
  const expected = new Set(pages.map((entry) => entry.path));
  for (const file of filesIn(join(REPO, DOCS))) {
    const path = `${DOCS}/${file.path}`;
    if (path.endsWith('.md') && !expected.has(path))
      removeFile(join(REPO, path));
  }
  const written = pages.filter((entry) =>
    writeAtomically(join(REPO, entry.path), entry.text)
  );
  return `${String(pages.length)} pages, ${String(written.length)} updated`;
}

export function writeGallery(knowledge: Knowledge): string {
  const owners = [
    { name: 'Ours', evidence: knowledge.ours.evidence },
    ...knowledge.competitors,
  ];
  const sections = owners.flatMap((owner) => {
    const shown = owner.evidence.flatMap((entry) => {
      const { image } = entry;
      if (image === null) return [];
      const path =
        image.storage === 'repository'
          ? join(REPO, image.path)
          : join(CACHE, 'evidence', `${image.sha256}.webp`);
      return existsSync(path)
        ? [`### ${entry.id}\n\n![${entry.id}](${path})\n\n${entry.description}`]
        : [];
    });
    return shown.length === 0 ? [] : [`## ${owner.name}`, ...shown];
  });
  const path = join(CACHE, 'GALLERY.md');
  writeAtomically(path, `# Evidence gallery\n\n${sections.join('\n\n')}\n`);
  return path;
}
