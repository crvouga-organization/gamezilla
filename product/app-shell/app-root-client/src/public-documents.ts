import { privacyContact } from '@product/product-brand-shared/brand-html';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import type { MessageDescriptor } from '@lingui/core';
import { renderPublicDocuments } from '@platform/ui-evidence-shared/documents';
import { PRIVACY_DATE, PRIVACY_POLICY, RETENTION } from './privacy-policy';
import { TERMS_DATE, TERMS_OF_SERVICE } from './terms-of-service';

function english(message: MessageDescriptor): string {
  if (!message.message) throw new Error('Missing public document text');
  return message.message;
}

function section(value: {
  readonly heading: MessageDescriptor;
  readonly paragraphs: readonly MessageDescriptor[];
}) {
  return {
    heading: english(value.heading),
    paragraphs: value.paragraphs.map(english),
  };
}

export function publicDocuments(brand = PRODUCT.brand): Record<string, string> {
  return renderPublicDocuments(brand, {
    privacyContact: privacyContact(brand.domain),
    privacyDate: english(PRIVACY_DATE),
    termsDate: english(TERMS_DATE),
    privacy: PRIVACY_POLICY.map(section),
    terms: TERMS_OF_SERVICE.map(section),
    retention: section(RETENTION),
  });
}
