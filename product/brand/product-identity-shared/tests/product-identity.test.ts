import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseProductIdentity,
  productIdentitySchema,
} from '@product/product-identity-shared/identity-schema';
import {
  OFFER_NAME,
  offerNameOf,
  PRODUCT,
  PRODUCT_NAME,
} from '@product/product-identity-shared/product-identity';
import * as z from 'zod';
import { mobileAssociations } from '../src/mobile-identity';

type JsonSchema = {
  type?: string | undefined;
  required?: string[] | undefined;
  properties?: Record<string, JsonSchema> | undefined;
  items?: JsonSchema | undefined;
};

const jsonSchema: z.ZodType<JsonSchema> = z.lazy(() =>
  z.object({
    type: z.string().optional(),
    required: z.array(z.string()).optional(),
    properties: z.record(z.string(), jsonSchema).optional(),
    items: jsonSchema.optional(),
  })
);

const SCHEMA = jsonSchema.parse(
  JSON.parse(
    readFileSync(
      join(
        import.meta.dir,
        '../../product-identity-shared-neutral/product-identity.schema.json'
      ),
      'utf8'
    )
  )
);

const MAX_SCHEMA_NODES = 10_000;

type Entry = readonly [path: readonly string[], leaf: unknown];
type Frame = { readonly path: readonly string[]; readonly node: JsonSchema };

function shape(root: JsonSchema): Entry[] {
  const entries: Entry[] = [];
  const pending: Frame[] = [{ path: [], node: root }];
  for (let visited = 0; visited < MAX_SCHEMA_NODES; visited++) {
    const frame = pending.pop();
    if (frame === undefined) return entries;
    for (const child of shapeFrame(frame, entries).reverse())
      pending.push(child);
  }
  throw new RangeError(`schema exceeds ${MAX_SCHEMA_NODES} nodes`);
}

function shapeFrame(frame: Frame, entries: Entry[]): Frame[] {
  const { path, node } = frame;
  if (node.properties !== undefined) {
    entries.push([[...path, 'required'], [...(node.required ?? [])].sort()]);
    return Object.entries(node.properties)
      .filter(([key]) => key !== '$schema')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => ({
        path: [...path, 'properties', key],
        node: child,
      }));
  }
  if (node.items !== undefined) {
    return [{ path: [...path, 'items'], node: node.items }];
  }
  entries.push([path, node.type]);
  return [];
}

describe('the product identity', () => {
  test('the offer label can change independently of the product and namespace', () => {
    const identity = (offerName: string | undefined) =>
      parseProductIdentity({
        ...PRODUCT,
        access: { copy: { name: offerName } },
      });
    expect(OFFER_NAME).toBe(offerNameOf(PRODUCT));
    expect(offerNameOf(identity(undefined))).toBe('Supporter');
    const renamed = identity('Patron');
    expect(offerNameOf(renamed)).toBe('Patron');
    expect(renamed.brand.name).toBe(PRODUCT_NAME);
    expect(renamed.technical).toEqual(PRODUCT.technical);
    expect(() => identity('  ')).toThrow('access.copy.name');
  });

  test('the repository file satisfies the neutral schema the TypeScript reader enforces', () => {
    const fromZod = jsonSchema.parse(z.toJSONSchema(productIdentitySchema));
    expect(shape(fromZod)).toEqual(shape(SCHEMA));
    expect(parseProductIdentity(PRODUCT)).toEqual(PRODUCT);
  });

  // regression: identity-svg-trailing-whitespace
  test('a configured SVG ending in a newline is normalized without accepting trailing markup', () => {
    const identity = (markSvg: string) => ({
      ...PRODUCT,
      brand: { ...PRODUCT.brand, markSvg },
    });
    expect(parseProductIdentity(identity('<svg></svg>\n')).brand.markSvg).toBe(
      '<svg></svg>'
    );
    expect(() =>
      parseProductIdentity(identity('<svg></svg>\n<script></script>'))
    ).toThrow('brand.markSvg');
    expect(() => parseProductIdentity(identity('  \n'))).toThrow(
      'brand.markSvg'
    );
  });

  test('an identity breaking the schema is refused with the field named', () => {
    expect(() =>
      parseProductIdentity({
        ...PRODUCT,
        technical: { namespace: 'Has Spaces' },
      })
    ).toThrow('technical.namespace');
    expect(() =>
      parseProductIdentity({
        ...PRODUCT,
        brand: { ...PRODUCT.brand, domain: 'nodot' },
      })
    ).toThrow('brand.domain');
  });
});

// regression: identity-svg-trailing-newline-blocks-ci
test('a logo read from an SVG file accepts its final newline', () => {
  const markSvg =
    '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>\n';
  const input = { ...PRODUCT, brand: { ...PRODUCT.brand, markSvg } };
  expect(parseProductIdentity(input).brand.markSvg).toBe(markSvg.trim());
});

test('logo whitespace acceptance still rejects content outside the SVG document', () => {
  for (const markSvg of [
    'not an svg',
    '<svg></svg>unexpected',
    'unexpected<svg></svg>',
  ]) {
    expect(() =>
      parseProductIdentity({ ...PRODUCT, brand: { ...PRODUCT.brand, markSvg } })
    ).toThrow('brand.markSvg');
  }
});

test('HTTPS sign-in and universal links identify the same iOS app', () => {
  const appIDs = ['AB12345678.' + PRODUCT.external.appleBundleId];
  expect(
    mobileAssociations(PRODUCT, 'AB12345678')['apple-app-site-association']
  ).toMatchObject({
    webcredentials: { apps: appIDs },
    applinks: {
      details: [
        {
          appIDs,
          components: [
            { '/': '/sso-callback' },
            { '/': '/chess/puzzle/*' },
            { '/': '/daily/*' },
            { '/': '/play' },
            { '/': '/play/*' },
            { '/': '/*/multiplayer' },
            { '/': '/profile/user/*' },
            { '/': '/space/*' },
            { '/': '/result/*' },
          ],
        },
      ],
    },
  });
});
