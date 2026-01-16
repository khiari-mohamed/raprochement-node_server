/*
  Warnings:

  - You are about to drop the column `details` on the `AuditLog` table. All the data in the column will be lost.
  - You are about to drop the column `jobId` on the `AuditLog` table. All the data in the column will be lost.
  - You are about to drop the column `accountingEntryId` on the `Match` table. All the data in the column will be lost.
  - You are about to drop the column `amountDiff` on the `Match` table. All the data in the column will be lost.
  - You are about to drop the column `confidence` on the `Match` table. All the data in the column will be lost.
  - You are about to drop the column `dateDiff` on the `Match` table. All the data in the column will be lost.
  - You are about to drop the column `jobId` on the `Match` table. All the data in the column will be lost.
  - You are about to drop the column `labelSimilarity` on the `Match` table. All the data in the column will be lost.
  - You are about to drop the column `matchType` on the `Match` table. All the data in the column will be lost.
  - You are about to drop the column `confidence` on the `UploadedFile` table. All the data in the column will be lost.
  - You are about to drop the column `filePath` on the `UploadedFile` table. All the data in the column will be lost.
  - You are about to drop the column `rowsCount` on the `UploadedFile` table. All the data in the column will be lost.
  - You are about to drop the column `userId` on the `UploadedFile` table. All the data in the column will be lost.
  - You are about to drop the `AccountingEntry` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `ReconciliationJob` table. If the table is not empty, all the data it contains will be lost.
  - Added the required column `entityId` to the `AuditLog` table without a default value. This is not possible if the table is not empty.
  - Added the required column `eventType` to the `AuditLog` table without a default value. This is not possible if the table is not empty.
  - Made the column `userId` on table `AuditLog` required. This step will fail if there are existing NULL values in that column.
  - Added the required column `updatedAt` to the `BankTransaction` table without a default value. This is not possible if the table is not empty.
  - Added the required column `matchRule` to the `Match` table without a default value. This is not possible if the table is not empty.
  - Added the required column `reconciliationId` to the `Match` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updatedAt` to the `Match` table without a default value. This is not possible if the table is not empty.
  - Added the required column `mimeType` to the `UploadedFile` table without a default value. This is not possible if the table is not empty.
  - Added the required column `originalName` to the `UploadedFile` table without a default value. This is not possible if the table is not empty.
  - Added the required column `path` to the `UploadedFile` table without a default value. This is not possible if the table is not empty.
  - Added the required column `size` to the `UploadedFile` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updatedAt` to the `User` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "AccountingEntry" DROP CONSTRAINT "AccountingEntry_fileId_fkey";

-- DropForeignKey
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_jobId_fkey";

-- DropForeignKey
ALTER TABLE "Match" DROP CONSTRAINT "Match_accountingEntryId_fkey";

-- DropForeignKey
ALTER TABLE "Match" DROP CONSTRAINT "Match_jobId_fkey";

-- DropForeignKey
ALTER TABLE "ReconciliationJob" DROP CONSTRAINT "ReconciliationJob_bankFileId_fkey";

-- DropForeignKey
ALTER TABLE "ReconciliationJob" DROP CONSTRAINT "ReconciliationJob_userId_fkey";

-- DropForeignKey
ALTER TABLE "UploadedFile" DROP CONSTRAINT "UploadedFile_userId_fkey";

-- DropIndex
DROP INDEX "Match_bankTransactionId_accountingEntryId_key";

-- AlterTable
ALTER TABLE "AuditLog" DROP COLUMN "details",
DROP COLUMN "jobId",
ADD COLUMN     "entityId" TEXT NOT NULL,
ADD COLUMN     "entityType" TEXT,
ADD COLUMN     "errorMessage" TEXT,
ADD COLUMN     "eventMetadata" JSONB,
ADD COLUMN     "eventType" TEXT NOT NULL,
ADD COLUMN     "executionTimeMs" INTEGER,
ADD COLUMN     "fallbackUsed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ipAddress" TEXT,
ADD COLUMN     "newValues" JSONB,
ADD COLUMN     "oldValues" JSONB,
ADD COLUMN     "reconciliationId" TEXT,
ADD COLUMN     "retryCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "success" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "userAgent" TEXT,
ALTER COLUMN "userId" SET NOT NULL,
ALTER COLUMN "userId" SET DEFAULT 'system';

-- AlterTable
ALTER TABLE "BankTransaction" ADD COLUMN     "aiCategory" TEXT,
ADD COLUMN     "aiConfidence" DOUBLE PRECISION,
ADD COLUMN     "category" TEXT,
ADD COLUMN     "normalizedDescription" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'unmatched',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "valueDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Match" DROP COLUMN "accountingEntryId",
DROP COLUMN "amountDiff",
DROP COLUMN "confidence",
DROP COLUMN "dateDiff",
DROP COLUMN "jobId",
DROP COLUMN "labelSimilarity",
DROP COLUMN "matchType",
ADD COLUMN     "accountingTransactionId" TEXT,
ADD COLUMN     "aiConfidence" DOUBLE PRECISION,
ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "isGroupMatch" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "matchRule" TEXT NOT NULL,
ADD COLUMN     "matchScore" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
ADD COLUMN     "reconNumber" TEXT,
ADD COLUMN     "reconciliationId" TEXT NOT NULL,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "validationComment" TEXT,
ALTER COLUMN "status" SET DEFAULT 'matched';

-- AlterTable
ALTER TABLE "UploadedFile" DROP COLUMN "confidence",
DROP COLUMN "filePath",
DROP COLUMN "rowsCount",
DROP COLUMN "userId",
ADD COLUMN     "mimeType" TEXT NOT NULL,
ADD COLUMN     "originalName" TEXT NOT NULL,
ADD COLUMN     "path" TEXT NOT NULL,
ADD COLUMN     "size" INTEGER NOT NULL,
ADD COLUMN     "uploadedBy" TEXT,
ALTER COLUMN "status" SET DEFAULT 'uploaded';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL,
ALTER COLUMN "name" DROP NOT NULL;

-- DropTable
DROP TABLE "AccountingEntry";

-- DropTable
DROP TABLE "ReconciliationJob";

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reconciliation" (
    "id" TEXT NOT NULL,
    "bankFileId" TEXT NOT NULL,
    "accountingFileId" TEXT NOT NULL,
    "bankTotal" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "accountingTotal" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "matchedCount" INTEGER NOT NULL DEFAULT 0,
    "suspenseCount" INTEGER NOT NULL DEFAULT 0,
    "initialGap" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "residualGap" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "coverageRatio" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "aiAssistedMatches" INTEGER NOT NULL DEFAULT 0,
    "explainedGap" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "bankSuspenseTotal" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "accountingSuspenseTotal" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "coveragePercentage" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "processingTime" DOUBLE PRECISION,
    "manualInterventions" INTEGER NOT NULL DEFAULT 0,
    "matchAccuracy" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "validationErrors" JSONB,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "errorMessage" TEXT,
    "rulesUsed" JSONB,
    "reportPath" TEXT,
    "reportGenerated" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL DEFAULT 'system',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingTransaction" (
    "id" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'TND',
    "description" TEXT NOT NULL,
    "normalizedDescription" TEXT,
    "accountCode" TEXT,
    "reference" TEXT,
    "pieceNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'unmatched',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SuspenseItem" (
    "id" TEXT NOT NULL,
    "reconciliationId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "transactionType" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "suggestedCategory" TEXT,
    "suggestedAccount" TEXT,
    "aiConfidence" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SuspenseItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AICallLog" (
    "id" TEXT NOT NULL,
    "functionName" TEXT NOT NULL,
    "modelName" TEXT NOT NULL DEFAULT 'gemini-2.0-flash-exp',
    "inputData" JSONB NOT NULL,
    "outputData" JSONB,
    "responseTimeMs" INTEGER,
    "tokensUsed" INTEGER,
    "reconciliationId" TEXT,
    "transactionId" TEXT,
    "success" BOOLEAN NOT NULL DEFAULT true,
    "errorMessage" TEXT,
    "confidenceScore" DOUBLE PRECISION,
    "isHallucination" BOOLEAN NOT NULL DEFAULT false,
    "validationStatus" TEXT,
    "validatedByUser" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AICallLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX "Reconciliation_status_idx" ON "Reconciliation"("status");

-- CreateIndex
CREATE INDEX "Reconciliation_createdBy_idx" ON "Reconciliation"("createdBy");

-- CreateIndex
CREATE INDEX "AccountingTransaction_fileId_idx" ON "AccountingTransaction"("fileId");

-- CreateIndex
CREATE INDEX "AccountingTransaction_date_idx" ON "AccountingTransaction"("date");

-- CreateIndex
CREATE INDEX "AccountingTransaction_status_idx" ON "AccountingTransaction"("status");

-- CreateIndex
CREATE INDEX "AccountingTransaction_amount_idx" ON "AccountingTransaction"("amount");

-- CreateIndex
CREATE INDEX "SuspenseItem_reconciliationId_idx" ON "SuspenseItem"("reconciliationId");

-- CreateIndex
CREATE INDEX "SuspenseItem_status_idx" ON "SuspenseItem"("status");

-- CreateIndex
CREATE INDEX "AICallLog_reconciliationId_idx" ON "AICallLog"("reconciliationId");

-- CreateIndex
CREATE INDEX "AICallLog_functionName_idx" ON "AICallLog"("functionName");

-- CreateIndex
CREATE INDEX "AICallLog_success_idx" ON "AICallLog"("success");

-- CreateIndex
CREATE INDEX "AuditLog_userId_idx" ON "AuditLog"("userId");

-- CreateIndex
CREATE INDEX "AuditLog_reconciliationId_idx" ON "AuditLog"("reconciliationId");

-- CreateIndex
CREATE INDEX "AuditLog_eventType_idx" ON "AuditLog"("eventType");

-- CreateIndex
CREATE INDEX "BankTransaction_fileId_idx" ON "BankTransaction"("fileId");

-- CreateIndex
CREATE INDEX "BankTransaction_date_idx" ON "BankTransaction"("date");

-- CreateIndex
CREATE INDEX "BankTransaction_status_idx" ON "BankTransaction"("status");

-- CreateIndex
CREATE INDEX "BankTransaction_amount_idx" ON "BankTransaction"("amount");

-- CreateIndex
CREATE INDEX "Match_reconciliationId_idx" ON "Match"("reconciliationId");

-- CreateIndex
CREATE INDEX "Match_status_idx" ON "Match"("status");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reconciliation" ADD CONSTRAINT "Reconciliation_bankFileId_fkey" FOREIGN KEY ("bankFileId") REFERENCES "UploadedFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reconciliation" ADD CONSTRAINT "Reconciliation_accountingFileId_fkey" FOREIGN KEY ("accountingFileId") REFERENCES "UploadedFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reconciliation" ADD CONSTRAINT "Reconciliation_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingTransaction" ADD CONSTRAINT "AccountingTransaction_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "UploadedFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "Reconciliation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_accountingTransactionId_fkey" FOREIGN KEY ("accountingTransactionId") REFERENCES "AccountingTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuspenseItem" ADD CONSTRAINT "SuspenseItem_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "Reconciliation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "Reconciliation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
