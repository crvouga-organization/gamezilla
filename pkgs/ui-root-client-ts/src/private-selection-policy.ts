export type SelectionPurpose = 'answer' | 'resource' | 'coordinate';
export type ChoicePurpose =
  | 'preference'
  | 'sort'
  | 'result-filter'
  | 'mode'
  | 'classification'
  | 'category-filter';

export function selectionPolicy(
  purpose: SelectionPurpose,
  count: number,
  lookup: boolean
) {
  return {
    searchable: lookup || count > 40,
    size: purpose === 'resource' ? 'sm' : 'md',
  } as const;
}

export function compareTogether(purpose: ChoicePurpose, count: number) {
  return (
    count > 0 &&
    count <= 4 &&
    (purpose === 'preference' ||
      purpose === 'sort' ||
      purpose === 'result-filter')
  );
}
