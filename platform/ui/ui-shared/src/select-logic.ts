import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import type { JSX } from '@solidjs/web';
import type { ComponentDataSet } from './component-id';

export type SelectSize = 'sm' | 'md' | 'lg';

export type SelectValue = string | number;

export type SelectOption<T extends SelectValue = string> = {
  label: JSX.Element;
  triggerLabel?: string;
  value: T;
  preview?: JSX.Element | undefined;
  disabled?: boolean | undefined;
  searchText?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
};

export type SelectRenderOption<T extends SelectValue> = (
  option: SelectOption<T>,
  selected: boolean,
  onPick: () => void
) => JSX.Element;

export type SelectProps<T extends SelectValue = string> = {
  options: readonly SelectOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  onOpen?: (() => void) | undefined;
  /** Optional label above the trigger. */
  label?: JSX.Element | undefined;
  help?: JSX.Element | undefined;
  /** Title in the surface; defaults to `label` when set, else `"Choose"`. */
  surfaceTitle?: JSX.Element | undefined;
  /** The semantic layer chooses placement based on the available room and option count. */
  surfacePresentation?: 'dropdown' | 'modal' | 'responsive' | undefined;
  /** Content rendered at the top of the surface body (below the title). */
  surfaceExtra?: JSX.Element | undefined;
  disabled?: boolean | undefined;
  /**
   * When true, the open surface shows a spinner instead of options.
   * Does not disable the trigger.
   */
  loading?: boolean | undefined;
  /**
   * When set (and not loading), the open surface shows a compact error above
   * the option list. Does not disable the trigger.
   */
  error?: JSX.Element | undefined;
  placeholder?: LocalizedString | undefined;
  /** Compact trigger for dense chrome (e.g. tab bars). Default `'md'`. */
  size?: SelectSize | undefined;
  /** Show a search box above the options that filters by label / `searchText`. */
  searchable?: boolean | undefined;
  searchPlaceholder?: LocalizedString | undefined;
  /** Custom row renderer; default renders label + preview + check mark. */
  renderOption?: SelectRenderOption<T> | undefined;
  /** Accessible name for the trigger when `label` is not a plain string. */
  'aria-label'?: string | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
  /** DOM `data-*` identifiers for the trigger button. */
  triggerDataSet?: ComponentDataSet | undefined;
};

export function selectOptionText<T extends SelectValue>(
  option: SelectOption<T>
): string {
  if (option.searchText !== undefined) return option.searchText;
  if (typeof option.label === 'string') return option.label;
  if (typeof option.label === 'number') return String(option.label);
  return '';
}

export function filterSelectOptions<T extends SelectValue>(
  options: readonly SelectOption<T>[],
  query: string
): SelectOption<T>[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...options];
  return options.filter((option) => {
    const text = selectOptionText(option);
    if (text === '') return true;
    return text.toLowerCase().includes(q);
  });
}

export function nextSelectOptionIndex(args: {
  key: string;
  current: number;
  count: number;
}): number | null {
  const { key, current, count } = args;
  if (count <= 0) return null;
  const last = count - 1;
  switch (key) {
    case 'ArrowDown':
      return current < 0 || current >= last ? 0 : current + 1;
    case 'ArrowUp':
      return current <= 0 ? last : current - 1;
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}

export function isTypeAheadKey(key: string): boolean {
  return key.length === 1 && key !== ' ';
}

export function typeAheadIndex(
  texts: readonly string[],
  buffer: string,
  from: number
): number | null {
  const needle = buffer.toLowerCase();
  if (needle === '' || texts.length === 0) return null;
  const cycling = needle.length === 1 || /^(.)\1+$/.test(needle);
  const probe = cycling ? (needle[0] ?? '') : needle;
  const start = cycling ? from + 1 : Math.max(from, 0);
  for (let step = 0; step < texts.length; step++) {
    const index = (start + step) % texts.length;
    if (texts[index]?.toLowerCase().startsWith(probe) === true) {
      return index;
    }
  }
  return null;
}
