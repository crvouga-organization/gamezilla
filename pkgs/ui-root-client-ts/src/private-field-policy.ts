export type FieldMeaning =
  | 'text'
  | 'email'
  | 'link'
  | 'search'
  | 'number'
  | 'digits'
  | 'dimension'
  | 'username'
  | 'seed'
  | 'proper-name';

export function fieldPlan(meaning: FieldMeaning) {
  return {
    input:
      meaning === 'email' || meaning === 'number' || meaning === 'search'
        ? meaning
        : 'text',
    numeric: meaning === 'digits' || meaning === 'dimension',
    exact:
      meaning === 'search' ||
      meaning === 'username' ||
      meaning === 'seed' ||
      meaning === 'link',
    grouped: meaning === 'dimension',
  } as const;
}

export type ResponseMeaning = 'comment' | 'description' | 'report';

export const responsePlan = {
  comment: { count: true, grow: false, rows: 3 },
  description: { count: false, grow: false, rows: 3 },
  report: { count: false, grow: true, rows: 5 },
} as const satisfies Record<
  ResponseMeaning,
  { count: boolean; grow: boolean; rows: number }
>;
