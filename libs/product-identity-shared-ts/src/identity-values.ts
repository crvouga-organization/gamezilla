import raw from '@libs/product-identity/product-identity.json' with {
  type: 'json',
};

export const IDENTITY = raw;
export const PRODUCT_NAME = raw.brand.name;
