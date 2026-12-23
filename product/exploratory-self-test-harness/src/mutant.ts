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

const PRODUCT_MODULE = /^(?:product|platform)\/[^/]+\/src\/.+\.ts$/;

export const SOURCE_EDIT = z.object({
  id: z.string().trim().min(1).max(150),
  file: z.string().regex(PRODUCT_MODULE),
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
  return file.split('/').slice(0, 2).join('/');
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
