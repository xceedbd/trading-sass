import { acceptConsentSchema, REQUIRED_LEGAL_DOCS } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerConsentsDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const docType = z.enum(REQUIRED_LEGAL_DOCS);
  const status = z
    .array(
      z.object({
        type: docType,
        currentVersion: z.string(),
        acceptedVersion: z.string().nullable(),
        acceptedAt: z.string().nullable(),
        upToDate: z.boolean(),
      }),
    )
    .openapi('ConsentStatus');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const auth = [{ bearerAuth: [] }];

  registry.registerPath({
    method: 'get',
    path: '/consents/documents',
    tags: ['consents'],
    summary: 'Current version of each legal document',
    responses: { 200: { description: 'Versions', content: ok(z.record(docType, z.string())) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/consents/me',
    tags: ['consents'],
    summary: "The user's consents vs. current versions",
    security: auth,
    responses: { 200: { description: 'Status', content: ok(status) }, 401: error('Not signed in') },
  });
  registry.registerPath({
    method: 'post',
    path: '/consents',
    tags: ['consents'],
    summary: 'Accept the current version of a document',
    security: auth,
    request: { body: { content: { 'application/json': { schema: acceptConsentSchema } } } },
    responses: {
      201: { description: 'Recorded; returns the new status', content: ok(status) },
      409: error('Not the current version (CONSENT_OUTDATED)'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/consents/eligibility',
    tags: ['consents'],
    summary: 'Whether the user may subscribe (country + consents)',
    security: auth,
    responses: {
      200: {
        description: 'Eligibility',
        content: ok(
          z.object({
            canSubscribe: z.boolean(),
            reasons: z.array(z.enum(['COUNTRY_MISSING', 'COUNTRY_BLOCKED', 'CONSENT_REQUIRED'])),
            missingConsents: z.array(docType),
          }),
        ),
      },
    },
  });
};
