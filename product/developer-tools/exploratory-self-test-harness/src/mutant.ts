import {
  readWorkspaces,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import * as z from 'zod';

export const DEFECT_KINDS = [
  'wrong rule',
  'duplicate effect',
  'wrong state transition',
  'lost acknowledged operation',
  'wrong authorization',
  'missing cleanup',
  'wrong retry',
  'broken recovery',
  'invalid convergence',
  'concurrency',
] as const;
export type DefectKind = (typeof DEFECT_KINDS)[number];

const ownerOf = workspaceOwner(
  readWorkspaces(REPOSITORY).filter(
    (workspace) => workspaceTier(workspace) !== 'apps'
  ),
  REPOSITORY
);

export const SOURCE_EDIT = z.object({
  id: z.string().trim().min(1).max(150),
  file: z.string().refine((file) => {
    const workspace = ownerOf(file);
    return (
      workspace !== undefined &&
      file.startsWith(workspace.path + '/src/') &&
      /\.tsx?$/.test(file) &&
      !file.split('/').includes('..')
    );
  }),
  find: z.string().min(1),
  replace: z.string(),
});

export type SourceEdit = z.infer<typeof SOURCE_EDIT>;

export type Mutant = SourceEdit & {
  readonly kind: DefectKind;
  readonly breaks: string;
};

export function fileNameOf({ id }: Pick<Mutant, 'id'>): string {
  return id.replaceAll('/', '.');
}

export function packageOf(file: string): string {
  const workspace = ownerOf(file);
  if (workspace === undefined)
    throw new Error(`No source workspace owns ${file}`);
  return workspace.path;
}

export function whyNoEdit(
  source: string | null,
  { file, find, replace }: SourceEdit
): string | null {
  if (source === null) return `${file} does not exist`;
  if (find === replace) return 'it changes nothing';
  const places = source.split(find).length - 1;
  return places === 1
    ? null
    : `the text it replaces occurs ${String(places)} times in ${file}`;
}
