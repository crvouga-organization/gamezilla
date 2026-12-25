import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import type { JSX } from '@solidjs/web';

export type CatalogListSearchProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: LocalizedString;
};

/**
 * Fixed search field for {@link CatalogList}.
 */
export function CatalogListSearch(props: CatalogListSearchProps): JSX.Element {
  return (
    <Field
      meaning="search"
      value={props.value}
      onEdit={props.onChangeText}
      placeholder={props.placeholder}
      accessibleName={props.placeholder}
    />
  );
}
