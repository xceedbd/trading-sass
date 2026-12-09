-- AlterTable
ALTER TABLE `backtest_runs` ADD COLUMN `error` TEXT NULL,
    ADD COLUMN `options` JSON NULL;
