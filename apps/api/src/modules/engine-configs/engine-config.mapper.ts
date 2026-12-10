import type { EngineConfigDto } from '@app/shared';
import type { EngineConfigRow } from './engine-configs.repository.js';

export class EngineConfigMapper {
  static toDto(row: EngineConfigRow): EngineConfigDto {
    const params = row.params;
    return {
      id: row.id,
      style: row.style,
      version: row.version,
      isActive: row.isActive,
      notes: row.notes,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      params: typeof params === 'object' && params !== null && !Array.isArray(params) ? params : {},
      signals: row._count.signals,
      backtestRuns: row._count.backtestRuns,
    };
  }
}
