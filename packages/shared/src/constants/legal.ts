/**
 * Legal documents a customer must have accepted (in their current version)
 * before subscribing. Current versions live in the `LEGAL_VERSIONS` app
 * setting so the admin can bump them; AUTO_TRADING is accepted per broker
 * account when auto-trading is switched on (F-037).
 */
export const REQUIRED_LEGAL_DOCS = [
  'TERMS_OF_SERVICE',
  'RISK_DISCLOSURE',
  'PRIVACY_POLICY',
] as const;
export type RequiredLegalDoc = (typeof REQUIRED_LEGAL_DOCS)[number];
