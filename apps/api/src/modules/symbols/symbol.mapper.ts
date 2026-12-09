import type { Symbol as SymbolRow, SymbolMap } from '@app/database';
import { ASSET_CLASSES, type AssetClass, type SymbolDto, type SymbolMapDto } from '@app/shared';

const isAssetClass = (value: string): value is AssetClass =>
  (ASSET_CLASSES as readonly string[]).includes(value);

export class SymbolMapper {
  static toDto(symbol: SymbolRow): SymbolDto {
    return {
      id: symbol.id,
      name: symbol.name,
      description: symbol.description,
      assetClass: isAssetClass(symbol.assetClass) ? symbol.assetClass : 'FX',
      digits: symbol.digits,
      pipSize: symbol.pipSize.toString(),
      contractSize: symbol.contractSize.toString(),
      feedSymbol: symbol.feedSymbol,
      isActive: symbol.isActive,
      sortOrder: symbol.sortOrder,
    };
  }

  static mapToDto(map: SymbolMap): SymbolMapDto {
    return {
      id: map.id,
      symbolId: map.symbolId,
      brokerServer: map.brokerServer,
      brokerSymbol: map.brokerSymbol,
      minLot: map.minLot.toFixed(2),
      maxLot: map.maxLot.toFixed(2),
      lotStep: map.lotStep.toFixed(2),
      stopsLevelPts: map.stopsLevelPts,
    };
  }
}
