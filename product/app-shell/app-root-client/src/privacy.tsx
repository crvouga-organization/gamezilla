import { privacyContact } from '@product/product-brand-shared/brand-html';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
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
