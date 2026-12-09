import type { CheckoutDto, InvoiceDto, SubscriptionDto } from '@app/shared';
import { ApiClient } from './api-client';

export class BillingApi extends ApiClient {
  /** Creates (or re-uses) the invoice for a plan and returns its payment link. */
  checkout(dto: CheckoutDto): Promise<InvoiceDto> {
    return this.post('/billing/checkout', dto);
  }

  invoices(): Promise<InvoiceDto[]> {
    return this.get('/billing/invoices');
  }

  invoice(id: string): Promise<InvoiceDto> {
    return this.get(`/billing/invoices/${encodeURIComponent(id)}`);
  }

  subscription(): Promise<SubscriptionDto | null> {
    return this.get('/billing/subscription');
  }
}
