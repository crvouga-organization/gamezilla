import { privacyContact } from '@libs/product-brand-shared-ts/brand-html';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { LegalScreenView } from './legal-screen-view';
import { PRIVACY_POLICY } from './privacy-policy';

export default function PrivacyPolicyScreen() {
  return (
    <LegalScreenView
      document="privacy"
      sections={PRIVACY_POLICY}
      contact={privacyContact(PRODUCT.brand.domain)}
    />
  );
}
