import * as z from 'zod';

const domain = z
  .string()
  .regex(/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);
const color = z.string().regex(/^#[0-9a-f]{6}$/);
const repository = z.string().regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/);

const label = z.string().trim().min(1).max(500);
const audience = z.string().regex(/^(account|entitled|manual)$/);
const access = z.strictObject({
  checkout: z.boolean().optional(),
  grants: z
    .strictObject({
      badge: audience.optional(),
      profileTheme: audience.optional(),
      spaceTheme: audience.optional(),
    })
    .optional(),
  copy: z
    .strictObject({
      name: label.max(40).optional(),
      badge: label.max(40).optional(),
      action: label.optional(),
      headline: label.optional(),
      summary: label.optional(),
      welcomeTitle: label.optional(),
      welcomeBody: label.optional(),
      description: label.optional(),
      billingDescription: label.optional(),
      pricingTitle: label.optional(),
      monthly: label.optional(),
      yearly: label.optional(),
      badgeBenefit: label.optional(),
      profileThemeBenefit: label.optional(),
      spaceThemeBenefit: label.optional(),
      defaultTheme: label.optional(),
      twilightTheme: label.optional(),
      auroraTheme: label.optional(),
      noEntitlementLabel: label.optional(),
      noSubscriptionTitle: label.optional(),
      trialAction: label.optional(),
      pausedTitle: label.optional(),
      badgeToggle: label.optional(),
      badgePreview: label.optional(),
      badgeHint: label.optional(),
      badgeHidden: label.optional(),
      badgePreviewHint: label.optional(),
      offerUnavailable: label.optional(),
      appearanceUnavailable: label.optional(),
      appearanceFallback: label.optional(),
      portalHeadline: label.optional(),
      callbackDescription: label.optional(),
    })
    .optional(),
});

export const productIdentitySchema = z
  .object({
    $schema: z.string().optional(),
    access: access.optional(),
    brand: z
      .object({
        name: z.string().min(2).max(40),
        shortName: z.string().min(2).max(12),
        domain,
        themeColor: color,
        backgroundColor: color,
        securityContact: z.string().regex(/^(mailto:|https:\/\/)/),
        markSvg: z
          .string()
          .trim()
          .regex(/^<svg[\s>][\s\S]*<\/svg>$/),
      })
      .strict(),
    technical: z
      .object({ namespace: z.string().regex(/^[a-z][a-z0-9]{1,19}$/) })
      .strict(),
    external: z
      .object({
        deepLinkScheme: z.string().regex(/^[a-z][a-z0-9+.-]*$/),
        appleBundleId: z.string().regex(/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/),
        sourceRepository: repository,
        previousSourceRepositories: z.array(repository),
        planetscaleOrganization: z.string().regex(/^[a-z0-9-]+$/),
        sentryOrganization: z.string().regex(/^[a-z0-9-]+$/),
        githubEnvironments: z.array(z.string().min(1)),
      })
      .strict(),
    aliases: z.array(z.string().min(3)).min(1),
  })
  .strict();

export type ProductIdentity = z.infer<typeof productIdentitySchema>;

export function parseProductIdentity(value: unknown): ProductIdentity {
  const result = productIdentitySchema.safeParse(value);
  if (!result.success)
    throw new Error(`PRODUCT_IDENTITY_JSON: ${z.prettifyError(result.error)}`);
  return result.data;
}

const configurationSchema = productIdentitySchema.extend({
  brand: productIdentitySchema.shape.brand
    .partial({ markSvg: true, backgroundColor: true })
    .transform(
      ({ markSvg: _mark, backgroundColor: _canvas, ...brand }) => brand
    ),
});

export type IdentityConfiguration = z.infer<typeof configurationSchema>;

export function parseIdentityConfiguration(
  value: unknown
): IdentityConfiguration {
  const result = configurationSchema.safeParse(value);
  if (!result.success)
    throw new Error(`PRODUCT_IDENTITY_JSON: ${z.prettifyError(result.error)}`);
  return result.data;
}
