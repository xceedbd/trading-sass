-- AlterTable
ALTER TABLE `trades` ADD COLUMN `breakevenAt` DATETIME(3) NULL,
    ADD COLUMN `initialStopLoss` DECIMAL(18, 6) NULL,
    ADD COLUMN `tp1HitAt` DATETIME(3) NULL;
