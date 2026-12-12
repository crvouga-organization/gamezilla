import type { ButtonIntent, ButtonVariant } from './button-face';
import type { ButtonSize } from './button-parts/index';
import type { LayoutMode } from './use-layout-mode';

export type ActionPurpose =
  | 'primary'
  | 'alternative'
  | 'support'
  | 'request-removal'
  | 'prerequisite';
export type ActionScope =
  | 'task'
  | 'item'
  | 'workflow'
  | 'choice'
  | 'command'
  | 'step'
  | 'turn';

type Treatment = {
  readonly intent: ButtonIntent;
  readonly variant: ButtonVariant;
};
const purposeTreatment = {
  primary: { intent: 'primary', variant: 'solid' },
  alternative: { intent: 'neutral', variant: 'outline' },
  support: { intent: 'neutral', variant: 'ghost' },
  'request-removal': { intent: 'danger', variant: 'outline' },
  prerequisite: { intent: 'neutral', variant: 'ghost' },
} as const satisfies Record<ActionPurpose, Treatment>;

type Capacity = {
  readonly size: ButtonSize;
  readonly fullWidth?: boolean;
  readonly flex?: 1 | 'content';
};
const scopeCapacity = {
  task: { size: 'md' },
  item: { size: 'sm' },
  choice: { size: 'md', flex: 1 },
  command: { size: 'sm', flex: 'content' },
  turn: { size: 'md', flex: 'content' },
  step: { size: 'lg', fullWidth: true },
} as const satisfies Record<Exclude<ActionScope, 'workflow'>, Capacity>;

export function actionCapacity(
  scope: ActionScope,
  layout: LayoutMode
): Capacity {
  if (scope !== 'workflow') return scopeCapacity[scope];
  return layout === 'compact' ? scopeCapacity.step : scopeCapacity.task;
}

export function actionTreatment(
  purpose: ActionPurpose,
  selected: boolean | undefined
): Treatment {
  if (
    purpose === 'request-removal' ||
    purpose === 'prerequisite' ||
    selected === undefined
  )
    return purposeTreatment[purpose];
  return selected ? purposeTreatment.primary : purposeTreatment.alternative;
}
