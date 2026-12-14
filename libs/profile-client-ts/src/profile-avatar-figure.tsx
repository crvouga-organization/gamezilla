import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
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
