import raw from '@product/identity-data/product-identity.json' with {
  type: 'json',
};

export const IDENTITY = raw;
export const PRODUCT_NAME = raw.brand.name;
