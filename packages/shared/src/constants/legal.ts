/**
 * Versions of the legal documents a user accepts at sign-up. Bump a version
 * when its text changes; consents are stored with the version accepted.
 * (Versioned consent management arrives in F-012.)
 */
export const LEGAL_DOC_VERSIONS = {
  TERMS_OF_SERVICE: '2026-12-09',
  RISK_DISCLOSURE: '2026-12-09',
  PRIVACY_POLICY: '2026-12-09',
} as const;
