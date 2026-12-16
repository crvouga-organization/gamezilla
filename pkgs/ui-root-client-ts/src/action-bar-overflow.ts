import type {
  ActionBarItem,
  ActionBarOverflowMode,
  ActionBarPartition,
  ActionBarTextAction,
} from './action-bar-logic';
import { isActionBarAvatarItem } from './action-bar-logic';
import { EllipsisIcon } from './create-icon/index';
import type { OverflowMenuAction } from './overflow-menu-button/index';

export function actionBarItemToOverflowAction(
  item: ActionBarItem,
  onClose: () => void
): OverflowMenuAction {
  const ariaLabel =
    item['aria-label'] ??
    (typeof item.label === 'string' ? item.label : undefined);
  return {
    id: item.id,
    label: item.label,
    icon: isActionBarAvatarItem(item) ? EllipsisIcon : item.icon,
    onClick: () => {
      onClose();
      item.onClick();
    },
    subtitle: item.subtitle,
    disabled:
      item.disabled === true || item.loading === true ? true : undefined,
    endsGroup: item.endsGroup === true ? true : undefined,
    tone: item.tone,
    cue: item.cue,
    trailing: item.trailing,
    leading: isActionBarAvatarItem(item) ? item.children : undefined,
    'aria-label': ariaLabel,
    dataSet: item.dataSet,
  };
}

export function textActionsToOverflow(
  actions: readonly ActionBarTextAction[],
  onClose: () => void
): OverflowMenuAction[] {
  return actions.map((action) => ({
    id: action.id,
    label: action.label,
    icon: EllipsisIcon,
    onClick: () => {
      onClose();
      action.onClick();
    },
    disabled: action.disabled,
    tone: action.intent === 'danger' ? 'destructive' : undefined,
    cue: action.cue,
    dataSet: action.dataSet,
  }));
}

export function collectOverflowActions(args: {
  overflow: ActionBarOverflowMode;
  overflowItems: readonly ActionBarItem[];
  overflowTextActions: readonly ActionBarTextAction[];
  onClose: () => void;
}): OverflowMenuAction[] {
  if (args.overflow === 'never') return [];
  return [
    ...args.overflowItems.map((item) =>
      actionBarItemToOverflowAction(item, args.onClose)
    ),
    ...textActionsToOverflow(args.overflowTextActions, args.onClose),
  ];
}

export type TextActionPartition = {
  inline: ActionBarTextAction[];
  overflow: ActionBarTextAction[];
};

export function partitionTextActions(
  actions: readonly ActionBarTextAction[],
  overflowMode: ActionBarOverflowMode
): TextActionPartition {
  if (overflowMode === 'never') return { inline: [...actions], overflow: [] };
  const inline: ActionBarTextAction[] = [];
  const overflow: ActionBarTextAction[] = [];
  for (const action of actions) {
    if (action.overflow === 'always') overflow.push(action);
    else inline.push(action);
  }
  return { inline, overflow };
}

export type CombinedOverflow = {
  partition: ActionBarPartition;
  inlineText: ActionBarTextAction[];
  overflowText: ActionBarTextAction[];
};

export function resolveCombinedOverflow(
  iconPartition: ActionBarPartition,
  text: TextActionPartition
): CombinedOverflow {
  const lonelyText =
    iconPartition.overflow.length === 0 && text.overflow.length === 1;
  return {
    partition: iconPartition,
    inlineText: lonelyText
      ? [...text.inline, ...text.overflow]
      : [...text.inline],
    overflowText: lonelyText ? [] : [...text.overflow],
  };
}
