import { randomBytes } from 'node:crypto';
import { hash } from 'argon2';
import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { ALL_STYLES, APP_SETTINGS, ENGINE_CONFIGS, PLANS, SYMBOLS } from './seed-data.js';

export interface SeedOptions {
  adminEmail: string;
  /** If empty, a random password is generated and returned once. */
  adminPassword?: string | undefined;
}

export interface SeedResult {
  plans: number;
  symbols: number;
  engineConfigs: number;
  settings: number;
  adminEmail: string;
  /** Only set when the admin was created now with a generated password. */
  generatedAdminPassword?: string;
}

/** Idempotent seeding: safe to run many times (upserts by unique keys). */
export class DatabaseSeeder {
  constructor(private readonly prisma: PrismaClient) {}

  async run(options: SeedOptions): Promise<SeedResult> {
    const plans = await this.seedPlans();
    const symbols = await this.seedSymbols();
    const engineConfigs = await this.seedEngineConfigs();
    const settings = await this.seedSettings();
    const generated = await this.seedAdmin(options);
    return {
      plans,
      symbols,
      engineConfigs,
      settings,
      adminEmail: options.adminEmail,
      ...(generated === undefined ? {} : { generatedAdminPassword: generated }),
    };
  }

  private async seedPlans(): Promise<number> {
    for (const plan of PLANS) {
      // Prices are owner-editable: only set them on create, never overwrite.
      await this.prisma.plan.upsert({
        where: { code: plan.code },
        create: {
          ...plan,
          priceUsd: new Prisma.Decimal(plan.priceUsd),
          allowedStyles: ALL_STYLES,
          allowAutoTrading: true,
        },
        update: {},
      });
    }
    return PLANS.length;
  }

  private async seedSymbols(): Promise<number> {
    for (const [index, s] of SYMBOLS.entries()) {
      await this.prisma.symbol.upsert({
        where: { name: s.name },
        create: {
          ...s,
          pipSize: new Prisma.Decimal(s.pipSize),
          contractSize: new Prisma.Decimal(s.contractSize),
          sortOrder: index + 1,
        },
        update: {},
      });
    }
    return SYMBOLS.length;
  }

  private async seedEngineConfigs(): Promise<number> {
    for (const config of ENGINE_CONFIGS) {
      const existing = await this.prisma.engineConfig.findFirst({ where: { style: config.style } });
      if (existing !== null) continue;
      await this.prisma.engineConfig.create({
        data: {
          style: config.style,
          version: 1,
          params: config.params as Prisma.InputJsonValue,
          isActive: true,
          notes: 'Initial defaults (EngineConfig defaults, docs/DETECTION_RULES.md)',
        },
      });
    }
    return ENGINE_CONFIGS.length;
  }

  private async seedSettings(): Promise<number> {
    for (const setting of APP_SETTINGS) {
      await this.prisma.appSetting.upsert({
        where: { key: setting.key },
        create: { key: setting.key, value: setting.value as Prisma.InputJsonValue },
        update: {},
      });
    }
    return APP_SETTINGS.length;
  }

  private async seedAdmin(options: SeedOptions): Promise<string | undefined> {
    const email = options.adminEmail.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing !== null) return undefined;

    const provided = options.adminPassword?.trim() ?? '';
    const password = provided === '' ? randomBytes(12).toString('base64url') : provided;
    await this.prisma.user.create({
      data: {
        email,
        name: 'Owner',
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: await hash(password, { type: 2 }), // argon2id
      },
    });
    return provided === '' ? password : undefined;
  }
}
