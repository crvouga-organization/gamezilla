import {
  type OverflowMenuAction,
  OverflowMenuButton,
  type OverflowMenuHeader,
} from '@pkgs/ui-root-client-ts/overflow-menu-button';
import type { JSX } from '@solidjs/web';
import {
  type Option,
  type OptionScope,
  optionPolicy,
  optionsPolicy,
} from './action-policy';
import type { Common } from './collection-structure';
import { Indicator } from './semantic-status';

export type { Option };

type OptionsProps = Common & {
  readonly name: string;
  readonly actions: readonly Option[];
  readonly defaultOpen?: boolean | undefined;
} & (
    | {
        scope: 'account';
        account: {
          title: string;
          description?: string | undefined;
          portrait: JSX.Element;
          identity: JSX.Element;
        };
      }
    | { scope: 'notebook'; subject: string }
    | { scope: Exclude<OptionScope, 'account' | 'notebook'> }
  );

function describeOptions(props: OptionsProps): OverflowMenuHeader | undefined {
  if (props.scope === 'account')
    return {
      title: props.account.title,
      subtitle: props.account.description,
      avatar: props.account.portrait,
    };
  if (props.scope === 'notebook') return { title: props.subject };
  return undefined;
}

function optionRows(actions: readonly Option[]): OverflowMenuAction[] {
  return actions.map((action, i) => {
    const row = optionPolicy(action, actions[i + 1]);
    if (action.task === 'connectivity')
      row.leading = <Indicator subject="connection" state={action.status} />;
    return row;
  });
}

/** Contextual tasks. The same task carries its feedback and risk treatment in every collection. */
export function Options(props: OptionsProps): JSX.Element {
  const policy = () => optionsPolicy(props.scope);
  return (
    <OverflowMenuButton
      aria-label={props.name}
      actions={optionRows(props.actions)}
      header={describeOptions(props)}
      trigger={props.scope === 'account' ? props.account.identity : undefined}
      size={policy().size}
      width={policy().width}
      icon={policy().icon}
      defaultOpen={props.defaultOpen}
      dataSet={props.dataSet}
    />
  );
}
