import { NAMESPACE } from '@product/product-identity-shared/product-identity';

export const PRODUCT_CONFIG = {
  postgres: {
    schema: 'public',
    productionHostnames: [] as const,
  },
  objectStore: {
    namespace: NAMESPACE,
  },
} as const;
