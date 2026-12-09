import { BaseModule, type DependencyContainer } from '@app/core';
import { SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';

/** App settings (kill switch, blocked countries, legal versions...). Admin routes come with F-040. */
export class SettingsModule extends BaseModule {
  readonly name = 'settings';
  readonly basePath = null;

  override register(container: DependencyContainer): void {
    container.registerSingleton(SettingsRepository);
    container.registerSingleton(SettingsService);
  }
}
