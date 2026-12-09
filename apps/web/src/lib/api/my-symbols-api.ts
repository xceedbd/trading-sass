import type { MySymbolsDto, UserSymbolsUpdateDto } from '@app/shared';
import { ApiClient } from './api-client';

/** The signed-in customer's followed pairs (F-030). */
export class MySymbolsApi extends ApiClient {
  mine(): Promise<MySymbolsDto> {
    return this.get('/me/symbols');
  }

  replace(dto: UserSymbolsUpdateDto): Promise<MySymbolsDto> {
    return this.put('/me/symbols', dto);
  }
}
