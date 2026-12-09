import {
  extendZodWithOpenApi,
  OpenAPIRegistry,
  OpenApiGeneratorV31,
} from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

extendZodWithOpenApi(z);

/** Collects route docs from modules; served at GET /api/v1/openapi.json (NFR-6). */
export class ApiDocs {
  readonly registry = new OpenAPIRegistry();

  constructor(private readonly version: string) {}

  /** Standard error envelope schema, reused by every route doc. */
  readonly errorSchema = z
    .object({
      success: z.literal(false),
      error: z.object({
        code: z.string(),
        message: z.string(),
        details: z.unknown().optional(),
        requestId: z.string().optional(),
      }),
    })
    .openapi('ApiError');

  generate(): Record<string, unknown> {
    const generator = new OpenApiGeneratorV31(this.registry.definitions);
    return generator.generateDocument({
      openapi: '3.1.0',
      info: { title: 'Trading SaaS API', version: this.version },
      servers: [{ url: '/api/v1' }],
    }) as unknown as Record<string, unknown>;
  }
}
