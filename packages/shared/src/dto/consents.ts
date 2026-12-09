import { z } from 'zod';
import { REQUIRED_LEGAL_DOCS, type RequiredLegalDoc } from '../constants/legal.js';

/** Accept the current version of one legal document. */
export const acceptConsentSchema = z.object({
  type: z.enum(REQUIRED_LEGAL_DOCS),
  version: z.string().trim().min(1).max(32),
});
export type AcceptConsentDto = z.output<typeof acceptConsentSchema>;

export interface ConsentStatus {
  type: RequiredLegalDoc;
  currentVersion: string;
  acceptedVersion: string | null;
  acceptedAt: string | null;
  upToDate: boolean;
}

export type EligibilityReason = 'COUNTRY_MISSING' | 'COUNTRY_BLOCKED' | 'CONSENT_REQUIRED';

/** Whether the user may buy a plan, and why not. */
export interface SubscriptionEligibility {
  canSubscribe: boolean;
  reasons: EligibilityReason[];
  missingConsents: RequiredLegalDoc[];
}
