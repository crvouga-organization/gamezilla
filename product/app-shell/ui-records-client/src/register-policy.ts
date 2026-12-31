export type FactKind =
  | 'identity'
  | 'quantity'
  | 'status'
  | 'reference'
  | 'time-of-day'
  | 'description'
  | 'moment';
const attributes = {
  identity: { primary: true },
  quantity: { align: 'end' },
  status: { width: 'min' },
  reference: { width: 'min' },
  'time-of-day': { width: 'min', align: 'end' },
  description: {},
  moment: {},
} as const;
export function attributePlan(kind: FactKind) {
  return attributes[kind];
}

type Issue = {
  readonly title: string;
  readonly onRetry: () => Promise<unknown>;
  readonly asOf?: string | undefined;
};
export type Retrieval =
  | { readonly state: 'ready' }
  | { readonly state: 'reading'; readonly label: string }
  | { readonly state: 'failed'; readonly failure: Issue }
  | {
      readonly state: 'retrying';
      readonly label: string;
      readonly failure: Issue;
    };

export function retrieval(input: {
  pending: boolean;
  label: string;
  failure: Issue | undefined;
}): Retrieval {
  const { pending, label, failure } = input;
  if (failure)
    return pending
      ? { state: 'retrying', label, failure }
      : { state: 'failed', failure };
  return pending ? { state: 'reading', label } : { state: 'ready' };
}
