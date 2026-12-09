-- CreateTable
CREATE TABLE `users` (
    `id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `emailVerifiedAt` DATETIME(3) NULL,
    `passwordHash` VARCHAR(255) NOT NULL,
    `name` VARCHAR(120) NULL,
    `role` ENUM('CUSTOMER', 'SUPPORT', 'ADMIN') NOT NULL DEFAULT 'CUSTOMER',
    `status` ENUM('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BANNED') NOT NULL DEFAULT 'PENDING_VERIFICATION',
    `country` CHAR(2) NULL,
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'UTC',
    `twoFactorEnabled` BOOLEAN NOT NULL DEFAULT false,
    `twoFactorSecret` VARCHAR(255) NULL,
    `telegramChatId` VARCHAR(64) NULL,
    `lastLoginAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    UNIQUE INDEX `users_telegramChatId_key`(`telegramChatId`),
    INDEX `users_role_idx`(`role`),
    INDEX `users_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `refreshTokenHash` VARCHAR(255) NOT NULL,
    `userAgent` VARCHAR(255) NULL,
    `ip` VARCHAR(45) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sessions_refreshTokenHash_key`(`refreshTokenHash`),
    INDEX `sessions_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_tokens` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `type` ENUM('EMAIL_VERIFY', 'PASSWORD_RESET', 'TELEGRAM_LINK') NOT NULL,
    `tokenHash` VARCHAR(255) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `auth_tokens_tokenHash_key`(`tokenHash`),
    INDEX `auth_tokens_userId_type_idx`(`userId`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `consents` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `type` ENUM('TERMS_OF_SERVICE', 'RISK_DISCLOSURE', 'PRIVACY_POLICY', 'AUTO_TRADING') NOT NULL,
    `version` VARCHAR(32) NOT NULL,
    `ip` VARCHAR(45) NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `consents_userId_type_idx`(`userId`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plans` (
    `id` VARCHAR(191) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(64) NOT NULL,
    `description` TEXT NULL,
    `priceUsd` DECIMAL(10, 2) NOT NULL,
    `intervalDays` INTEGER NOT NULL DEFAULT 30,
    `maxSymbols` INTEGER NOT NULL,
    `maxBrokerAccounts` INTEGER NOT NULL DEFAULT 1,
    `allowAutoTrading` BOOLEAN NOT NULL DEFAULT true,
    `allowedStyles` JSON NOT NULL,
    `trialDays` INTEGER NOT NULL DEFAULT 0,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `plans_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscriptions` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `status` ENUM('TRIAL', 'PENDING_PAYMENT', 'ACTIVE', 'GRACE', 'EXPIRED', 'CANCELLED') NOT NULL DEFAULT 'PENDING_PAYMENT',
    `currentPeriodStart` DATETIME(3) NULL,
    `currentPeriodEnd` DATETIME(3) NULL,
    `graceUntil` DATETIME(3) NULL,
    `cancelAtPeriodEnd` BOOLEAN NOT NULL DEFAULT false,
    `cancelledAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `subscriptions_userId_status_idx`(`userId`, `status`),
    INDEX `subscriptions_status_currentPeriodEnd_idx`(`status`, `currentPeriodEnd`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoices` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `subscriptionId` VARCHAR(191) NULL,
    `planId` VARCHAR(191) NOT NULL,
    `provider` ENUM('NOWPAYMENTS', 'MANUAL') NOT NULL DEFAULT 'NOWPAYMENTS',
    `providerInvoiceId` VARCHAR(128) NULL,
    `providerPaymentId` VARCHAR(128) NULL,
    `paymentUrl` TEXT NULL,
    `amountUsd` DECIMAL(10, 2) NOT NULL,
    `payCurrency` VARCHAR(16) NULL,
    `payAmount` DECIMAL(20, 8) NULL,
    `actuallyPaid` DECIMAL(20, 8) NULL,
    `txHash` VARCHAR(128) NULL,
    `status` ENUM('WAITING', 'CONFIRMING', 'PARTIALLY_PAID', 'PAID', 'EXPIRED', 'FAILED', 'REFUNDED') NOT NULL DEFAULT 'WAITING',
    `periodDays` INTEGER NOT NULL,
    `expiresAt` DATETIME(3) NULL,
    `paidAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `invoices_providerInvoiceId_key`(`providerInvoiceId`),
    INDEX `invoices_userId_status_idx`(`userId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_webhooks` (
    `id` VARCHAR(191) NOT NULL,
    `provider` ENUM('NOWPAYMENTS', 'MANUAL') NOT NULL,
    `invoiceId` VARCHAR(191) NULL,
    `idempotencyKey` VARCHAR(191) NOT NULL,
    `signatureValid` BOOLEAN NOT NULL,
    `payload` JSON NOT NULL,
    `processedAt` DATETIME(3) NULL,
    `error` TEXT NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `payment_webhooks_idempotencyKey_key`(`idempotencyKey`),
    INDEX `payment_webhooks_invoiceId_idx`(`invoiceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `broker_accounts` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `label` VARCHAR(64) NULL,
    `platform` ENUM('MT4', 'MT5') NOT NULL,
    `brokerName` VARCHAR(64) NULL,
    `server` VARCHAR(128) NOT NULL,
    `login` VARCHAR(32) NOT NULL,
    `provider` ENUM('METAAPI', 'SELF_HOSTED') NOT NULL DEFAULT 'METAAPI',
    `providerAccountId` VARCHAR(128) NULL,
    `accessType` ENUM('READONLY', 'TRADING') NOT NULL,
    `isDemo` BOOLEAN NOT NULL DEFAULT false,
    `isDataFeed` BOOLEAN NOT NULL DEFAULT false,
    `currency` VARCHAR(8) NULL,
    `leverage` INTEGER NULL,
    `balance` DECIMAL(18, 2) NULL,
    `equity` DECIMAL(18, 2) NULL,
    `autoTradeEnabled` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('PENDING', 'DEPLOYING', 'CONNECTED', 'DISCONNECTED', 'ERROR', 'REMOVED') NOT NULL DEFAULT 'PENDING',
    `lastError` TEXT NULL,
    `lastSyncedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `broker_accounts_providerAccountId_key`(`providerAccountId`),
    INDEX `broker_accounts_status_idx`(`status`),
    INDEX `broker_accounts_autoTradeEnabled_idx`(`autoTradeEnabled`),
    UNIQUE INDEX `broker_accounts_userId_server_login_key`(`userId`, `server`, `login`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `symbols` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(32) NOT NULL,
    `description` VARCHAR(128) NULL,
    `assetClass` VARCHAR(16) NOT NULL,
    `digits` INTEGER NOT NULL,
    `pipSize` DECIMAL(12, 6) NOT NULL,
    `contractSize` DECIMAL(18, 4) NOT NULL,
    `feedSymbol` VARCHAR(32) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `symbols_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `symbol_maps` (
    `id` VARCHAR(191) NOT NULL,
    `symbolId` VARCHAR(191) NOT NULL,
    `brokerServer` VARCHAR(128) NOT NULL,
    `brokerSymbol` VARCHAR(32) NOT NULL,
    `minLot` DECIMAL(10, 2) NOT NULL DEFAULT 0.01,
    `maxLot` DECIMAL(10, 2) NOT NULL DEFAULT 100,
    `lotStep` DECIMAL(10, 2) NOT NULL DEFAULT 0.01,
    `stopsLevelPts` INTEGER NOT NULL DEFAULT 0,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `symbol_maps_brokerServer_brokerSymbol_idx`(`brokerServer`, `brokerSymbol`),
    UNIQUE INDEX `symbol_maps_symbolId_brokerServer_key`(`symbolId`, `brokerServer`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_symbols` (
    `userId` VARCHAR(191) NOT NULL,
    `symbolId` VARCHAR(191) NOT NULL,
    `styles` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `user_symbols_symbolId_idx`(`symbolId`),
    PRIMARY KEY (`userId`, `symbolId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `candles` (
    `symbolId` VARCHAR(191) NOT NULL,
    `timeframe` ENUM('M1', 'M2', 'M3', 'M5', 'M10', 'M15', 'M30', 'H1', 'H4', 'H6', 'H12', 'D1', 'W1', 'MN1') NOT NULL,
    `time` DATETIME(3) NOT NULL,
    `open` DECIMAL(18, 6) NOT NULL,
    `high` DECIMAL(18, 6) NOT NULL,
    `low` DECIMAL(18, 6) NOT NULL,
    `close` DECIMAL(18, 6) NOT NULL,
    `volume` INTEGER NOT NULL DEFAULT 0,

    INDEX `candles_timeframe_time_idx`(`timeframe`, `time`),
    PRIMARY KEY (`symbolId`, `timeframe`, `time`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `engine_configs` (
    `id` VARCHAR(191) NOT NULL,
    `style` ENUM('SCALP', 'DAY', 'SWING') NOT NULL,
    `version` INTEGER NOT NULL,
    `params` JSON NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT false,
    `notes` TEXT NULL,
    `createdBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `engine_configs_style_isActive_idx`(`style`, `isActive`),
    UNIQUE INDEX `engine_configs_style_version_key`(`style`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `zones` (
    `id` VARCHAR(191) NOT NULL,
    `symbolId` VARCHAR(191) NOT NULL,
    `timeframe` ENUM('M1', 'M2', 'M3', 'M5', 'M10', 'M15', 'M30', 'H1', 'H4', 'H6', 'H12', 'D1', 'W1', 'MN1') NOT NULL,
    `kind` ENUM('SUPPLY', 'DEMAND', 'FVG_BULL', 'FVG_BEAR', 'BREAKER', 'FLIP') NOT NULL,
    `subtype` VARCHAR(32) NOT NULL,
    `low` DECIMAL(18, 6) NOT NULL,
    `high` DECIMAL(18, 6) NOT NULL,
    `originTime` DATETIME(3) NOT NULL,
    `score` INTEGER NOT NULL DEFAULT 0,
    `state` VARCHAR(16) NOT NULL DEFAULT 'FRESH',
    `meta` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `zones_symbolId_state_idx`(`symbolId`, `state`),
    UNIQUE INDEX `zones_symbolId_timeframe_kind_originTime_key`(`symbolId`, `timeframe`, `kind`, `originTime`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `signals` (
    `id` VARCHAR(191) NOT NULL,
    `symbolId` VARCHAR(191) NOT NULL,
    `engineConfigId` VARCHAR(191) NOT NULL,
    `style` ENUM('SCALP', 'DAY', 'SWING') NOT NULL,
    `direction` ENUM('BUY', 'SELL') NOT NULL,
    `entryLow` DECIMAL(18, 6) NOT NULL,
    `entryHigh` DECIMAL(18, 6) NOT NULL,
    `entry` DECIMAL(18, 6) NOT NULL,
    `stopLoss` DECIMAL(18, 6) NOT NULL,
    `takeProfit1` DECIMAL(18, 6) NOT NULL,
    `takeProfitFinal` DECIMAL(18, 6) NOT NULL,
    `riskReward` DECIMAL(6, 2) NOT NULL,
    `score` INTEGER NOT NULL,
    `confluenceCount` INTEGER NOT NULL,
    `confluences` JSON NOT NULL,
    `timeframes` JSON NOT NULL,
    `analysisSnapshot` JSON NOT NULL,
    `explanation` TEXT NULL,
    `explanationModel` VARCHAR(64) NULL,
    `dedupeKey` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'TRIGGERED', 'TP1_HIT', 'TP_HIT', 'SL_HIT', 'BREAKEVEN', 'EXPIRED', 'INVALIDATED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `triggeredAt` DATETIME(3) NULL,
    `closedAt` DATETIME(3) NULL,
    `resultR` DECIMAL(6, 2) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `signals_dedupeKey_key`(`dedupeKey`),
    INDEX `signals_symbolId_style_status_idx`(`symbolId`, `style`, `status`),
    INDEX `signals_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `risk_settings` (
    `userId` VARCHAR(191) NOT NULL,
    `riskPercent` DECIMAL(5, 2) NOT NULL DEFAULT 1.00,
    `dailyLossLimitPct` DECIMAL(5, 2) NOT NULL DEFAULT 3.00,
    `maxOpenTrades` INTEGER NOT NULL DEFAULT 3,
    `autoTradeStyles` JSON NOT NULL,
    `partialClosePct` DECIMAL(5, 2) NOT NULL DEFAULT 50.00,
    `partialAtR` DECIMAL(4, 2) NOT NULL DEFAULT 2.00,
    `moveSlToBe` BOOLEAN NOT NULL DEFAULT true,
    `maxSpreadPoints` INTEGER NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `daily_risk_states` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `tradingDay` DATE NOT NULL,
    `startingBalance` DECIMAL(18, 2) NOT NULL,
    `realizedPnl` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `haltedAt` DATETIME(3) NULL,
    `haltReason` VARCHAR(255) NULL,

    UNIQUE INDEX `daily_risk_states_userId_tradingDay_key`(`userId`, `tradingDay`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trades` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `brokerAccountId` VARCHAR(191) NOT NULL,
    `signalId` VARCHAR(191) NULL,
    `symbolId` VARCHAR(191) NOT NULL,
    `source` ENUM('AUTO', 'MANUAL') NOT NULL,
    `direction` ENUM('BUY', 'SELL') NOT NULL,
    `orderType` ENUM('MARKET', 'LIMIT', 'STOP') NOT NULL,
    `brokerSymbol` VARCHAR(32) NOT NULL,
    `brokerOrderId` VARCHAR(64) NULL,
    `brokerPositionId` VARCHAR(64) NULL,
    `lot` DECIMAL(10, 2) NOT NULL,
    `remainingLot` DECIMAL(10, 2) NOT NULL,
    `requestedEntry` DECIMAL(18, 6) NOT NULL,
    `filledPrice` DECIMAL(18, 6) NULL,
    `stopLoss` DECIMAL(18, 6) NOT NULL,
    `takeProfit` DECIMAL(18, 6) NOT NULL,
    `riskPercent` DECIMAL(5, 2) NULL,
    `riskAmount` DECIMAL(18, 2) NULL,
    `status` ENUM('QUEUED', 'PENDING', 'OPEN', 'PARTIALLY_CLOSED', 'CLOSED', 'CANCELLED', 'REJECTED', 'FAILED') NOT NULL DEFAULT 'QUEUED',
    `closePrice` DECIMAL(18, 6) NULL,
    `profit` DECIMAL(18, 2) NULL,
    `commission` DECIMAL(18, 2) NULL,
    `swap` DECIMAL(18, 2) NULL,
    `idempotencyKey` VARCHAR(191) NOT NULL,
    `errorMessage` TEXT NULL,
    `openedAt` DATETIME(3) NULL,
    `closedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `trades_idempotencyKey_key`(`idempotencyKey`),
    INDEX `trades_userId_status_idx`(`userId`, `status`),
    INDEX `trades_brokerAccountId_status_idx`(`brokerAccountId`, `status`),
    INDEX `trades_signalId_idx`(`signalId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trade_events` (
    `id` VARCHAR(191) NOT NULL,
    `tradeId` VARCHAR(191) NOT NULL,
    `type` ENUM('ORDER_PLACED', 'ORDER_FILLED', 'ORDER_REJECTED', 'ORDER_CANCELLED', 'SL_MODIFIED', 'TP_MODIFIED', 'PARTIAL_CLOSE', 'MOVED_TO_BREAKEVEN', 'CLOSED_TP', 'CLOSED_SL', 'CLOSED_MANUAL', 'ERROR') NOT NULL,
    `price` DECIMAL(18, 6) NULL,
    `lot` DECIMAL(10, 2) NULL,
    `payload` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `trade_events_tradeId_createdAt_idx`(`tradeId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_preferences` (
    `userId` VARCHAR(191) NOT NULL,
    `telegramEnabled` BOOLEAN NOT NULL DEFAULT true,
    `webPushEnabled` BOOLEAN NOT NULL DEFAULT true,
    `emailEnabled` BOOLEAN NOT NULL DEFAULT false,
    `onNewSignal` BOOLEAN NOT NULL DEFAULT true,
    `onTradeOpened` BOOLEAN NOT NULL DEFAULT true,
    `onTradeClosed` BOOLEAN NOT NULL DEFAULT true,
    `onRiskHalt` BOOLEAN NOT NULL DEFAULT true,
    `onBilling` BOOLEAN NOT NULL DEFAULT true,
    `quietHours` JSON NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `push_subscriptions` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `endpoint` VARCHAR(512) NOT NULL,
    `p256dh` VARCHAR(255) NOT NULL,
    `auth` VARCHAR(255) NOT NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `push_subscriptions_userId_idx`(`userId`),
    UNIQUE INDEX `push_subscriptions_endpoint_key`(`endpoint`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `signalId` VARCHAR(191) NULL,
    `channel` ENUM('TELEGRAM', 'WEB_PUSH', 'EMAIL', 'IN_APP') NOT NULL,
    `type` VARCHAR(48) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `status` ENUM('QUEUED', 'SENT', 'FAILED', 'READ') NOT NULL DEFAULT 'QUEUED',
    `error` TEXT NULL,
    `sentAt` DATETIME(3) NULL,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_userId_status_idx`(`userId`, `status`),
    INDEX `notifications_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `backtest_runs` (
    `id` VARCHAR(191) NOT NULL,
    `engineConfigId` VARCHAR(191) NOT NULL,
    `style` ENUM('SCALP', 'DAY', 'SWING') NOT NULL,
    `symbols` JSON NOT NULL,
    `fromDate` DATETIME(3) NOT NULL,
    `toDate` DATETIME(3) NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'QUEUED',
    `metrics` JSON NULL,
    `createdBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,

    INDEX `backtest_runs_style_createdAt_idx`(`style`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `backtest_trades` (
    `id` VARCHAR(191) NOT NULL,
    `runId` VARCHAR(191) NOT NULL,
    `symbol` VARCHAR(32) NOT NULL,
    `direction` ENUM('BUY', 'SELL') NOT NULL,
    `entryTime` DATETIME(3) NOT NULL,
    `entry` DECIMAL(18, 6) NOT NULL,
    `stopLoss` DECIMAL(18, 6) NOT NULL,
    `takeProfit` DECIMAL(18, 6) NOT NULL,
    `exitTime` DATETIME(3) NULL,
    `exitPrice` DECIMAL(18, 6) NULL,
    `resultR` DECIMAL(6, 2) NULL,
    `meta` JSON NULL,

    INDEX `backtest_trades_runId_idx`(`runId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `app_settings` (
    `key` VARCHAR(64) NOT NULL,
    `value` JSON NOT NULL,
    `updatedBy` VARCHAR(191) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` VARCHAR(191) NOT NULL,
    `actorId` VARCHAR(191) NULL,
    `action` VARCHAR(64) NOT NULL,
    `entity` VARCHAR(64) NOT NULL,
    `entityId` VARCHAR(64) NULL,
    `ip` VARCHAR(45) NULL,
    `meta` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_actorId_createdAt_idx`(`actorId`, `createdAt`),
    INDEX `audit_logs_entity_entityId_idx`(`entity`, `entityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `auth_tokens` ADD CONSTRAINT `auth_tokens_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `consents` ADD CONSTRAINT `consents_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `subscriptions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_webhooks` ADD CONSTRAINT `payment_webhooks_invoiceId_fkey` FOREIGN KEY (`invoiceId`) REFERENCES `invoices`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `broker_accounts` ADD CONSTRAINT `broker_accounts_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `symbol_maps` ADD CONSTRAINT `symbol_maps_symbolId_fkey` FOREIGN KEY (`symbolId`) REFERENCES `symbols`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_symbols` ADD CONSTRAINT `user_symbols_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_symbols` ADD CONSTRAINT `user_symbols_symbolId_fkey` FOREIGN KEY (`symbolId`) REFERENCES `symbols`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `candles` ADD CONSTRAINT `candles_symbolId_fkey` FOREIGN KEY (`symbolId`) REFERENCES `symbols`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `zones` ADD CONSTRAINT `zones_symbolId_fkey` FOREIGN KEY (`symbolId`) REFERENCES `symbols`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `signals` ADD CONSTRAINT `signals_symbolId_fkey` FOREIGN KEY (`symbolId`) REFERENCES `symbols`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `signals` ADD CONSTRAINT `signals_engineConfigId_fkey` FOREIGN KEY (`engineConfigId`) REFERENCES `engine_configs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `risk_settings` ADD CONSTRAINT `risk_settings_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `daily_risk_states` ADD CONSTRAINT `daily_risk_states_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trades` ADD CONSTRAINT `trades_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trades` ADD CONSTRAINT `trades_brokerAccountId_fkey` FOREIGN KEY (`brokerAccountId`) REFERENCES `broker_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trades` ADD CONSTRAINT `trades_signalId_fkey` FOREIGN KEY (`signalId`) REFERENCES `signals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trades` ADD CONSTRAINT `trades_symbolId_fkey` FOREIGN KEY (`symbolId`) REFERENCES `symbols`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trade_events` ADD CONSTRAINT `trade_events_tradeId_fkey` FOREIGN KEY (`tradeId`) REFERENCES `trades`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_preferences` ADD CONSTRAINT `notification_preferences_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `push_subscriptions` ADD CONSTRAINT `push_subscriptions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_signalId_fkey` FOREIGN KEY (`signalId`) REFERENCES `signals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `backtest_runs` ADD CONSTRAINT `backtest_runs_engineConfigId_fkey` FOREIGN KEY (`engineConfigId`) REFERENCES `engine_configs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `backtest_trades` ADD CONSTRAINT `backtest_trades_runId_fkey` FOREIGN KEY (`runId`) REFERENCES `backtest_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
