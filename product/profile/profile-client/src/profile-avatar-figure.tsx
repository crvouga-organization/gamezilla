import { useLingui } from '@platform/lingui-solid-client/macro';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';

export function ProfileAvatarFigure(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="portrait" name={t`Your avatar`}>
      {props.children}
    </Section>
  );
}
