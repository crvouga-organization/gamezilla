import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  CollectionContext,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Transfer } from '@platform/ui-semantic-client/semantic-field';
import { Page } from '@platform/ui-semantic-client/semantic-page';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type CommitProvenance = {
  readonly fullHash: string;
  readonly shortHash: string;
  readonly committedAt: string;
};

export type AboutScreenViewProps = {
  readonly version: string;
  readonly platform?: string | undefined;
  readonly buildMode: 'development' | 'production';
  /** `null` when the build carries no commit information. */
  readonly provenance: CommitProvenance | null;
  /** Published email address or HTTPS contact page. */
  readonly securityContact: string;
  /** Clipboard sink for the full commit hash. */
  readonly copy: (text: string) => Promise<void>;
};

function CommitField(props: {
  readonly provenance: CommitProvenance | null;
  readonly copy: (text: string) => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.provenance}>
      {(p) => (
        <CollectionContext>
          <Transfer
            purpose="revision"
            label={<Trans>Commit</Trans>}
            value={p().fullHash}
            copy={props.copy}
            explanation={t`Copy this when you report a problem`}
            dataSet={{ testid: 'about-full-commit' }}
          />
        </CollectionContext>
      )}
    </Show>
  );
}

function BuildSection(props: {
  readonly buildMode: string;
  readonly provenance: CommitProvenance | null;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={<Trans>Build</Trans>}
      dataSet={{ testid: 'about-build' }}
    >
      <Entry behavior="read" title={t`Build mode`} value={props.buildMode} />
      <Show
        when={props.provenance}
        fallback={
          <Entry behavior="read" title={t`Commit`} value={t`Unavailable`} />
        }
      >
        {(p) => (
          <Entry
            behavior="read"
            title={t`Committed`}
            value={p().committedAt}
            valueKind="timestamp"
          />
        )}
      </Show>
    </Collection>
  );
}

function LegalLinks(): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>Legal</Trans>}>
      <Entry
        behavior="visit"
        title={t`Privacy Policy`}
        href="/privacy"
        dataSet={{ testid: 'about-privacy' }}
      />
      <Entry
        behavior="visit"
        title={t`Terms of Service`}
        href="/terms"
        dataSet={{ testid: 'about-terms' }}
      />
    </Collection>
  );
}

/**
 * `/more/about`, presentational: what most people come for first (version,
 * legal documents, the security contact), then the build facts a bug report
 * needs. `AboutScreen` reads the build-time metadata and hands it in.
 */
export function AboutScreenView(props: AboutScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const contact = () =>
    /^(?:https:\/\/|mailto:)/.test(props.securityContact)
      ? props.securityContact
      : `mailto:${props.securityContact}`;
  const buildMode = (): string =>
    props.buildMode === 'development' ? t`Development` : t`Production`;

  return (
    <Page
      purpose="settings"
      route="about"
      onRefresh={false}
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>About</Trans> },
      ]}
    >
      <Collection scope="topic" title={<Trans>App</Trans>}>
        <Entry behavior="read" title={t`Name`} value={PRODUCT_NAME} />
        <Entry
          behavior="read"
          title={t`Version`}
          value={props.version}
          dataSet={{ testid: Handles.aboutVersion }}
        />
        <Entry
          behavior="read"
          title={t`Platform`}
          value={props.platform ?? 'Web'}
        />
      </Collection>

      <LegalLinks />

      <Collection scope="topic" title={<Trans>Player safety</Trans>}>
        <Entry
          behavior="visit"
          title={t`Report a player or content`}
          description={t`Include the public username, where and when it happened, and what you saw. Never include passwords or sign-in codes.`}
          href={contact()}
          dataSet={{ testid: 'about-report-abuse' }}
        />
      </Collection>

      <Collection scope="topic" title={<Trans>Security</Trans>}>
        <Entry
          behavior="visit"
          title={t`Report a security problem`}
          description={props.securityContact}
          href={contact()}
          dataSet={{ testid: Handles.aboutSecurityContact }}
        />
      </Collection>

      <BuildSection buildMode={buildMode()} provenance={props.provenance} />
      <CommitField provenance={props.provenance} copy={props.copy} />
    </Page>
  );
}
