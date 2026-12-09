import type {
  SymbolCreateDto,
  SymbolDto,
  SymbolMapDto,
  SymbolMapUpsertDto,
  SymbolUpdateDto,
  SymbolWithMapsDto,
} from '@app/shared';
import { ApiClient } from './api-client';

export class SymbolsApi extends ApiClient {
  list(): Promise<SymbolDto[]> {
    return this.get('/symbols');
  }

  /** Admin: every symbol with its broker mappings. */
  listAll(): Promise<SymbolWithMapsDto[]> {
    return this.get('/symbols/admin');
  }

  create(dto: SymbolCreateDto): Promise<SymbolDto> {
    return this.post('/symbols', dto);
  }

  update(id: string, dto: SymbolUpdateDto): Promise<SymbolDto> {
    return this.patch(`/symbols/${encodeURIComponent(id)}`, dto);
  }

  deactivate(id: string): Promise<SymbolDto> {
    return this.delete(`/symbols/${encodeURIComponent(id)}`);
  }

  saveMap(symbolId: string, dto: SymbolMapUpsertDto): Promise<SymbolMapDto> {
    return this.put(`/symbols/${encodeURIComponent(symbolId)}/maps`, dto);
  }

  removeMap(symbolId: string, mapId: string): Promise<void> {
    return this.delete(
      `/symbols/${encodeURIComponent(symbolId)}/maps/${encodeURIComponent(mapId)}`,
    );
  }
}
