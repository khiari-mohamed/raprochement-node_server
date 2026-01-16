-- CreateTable
CREATE TABLE "LearningPattern" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "isCorrect" BOOLEAN NOT NULL,
    "layerUsed" TEXT NOT NULL,
    "features" TEXT NOT NULL,
    "layerWeights" TEXT NOT NULL,
    "featureWeights" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningPattern_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemConfig" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LearningPattern_matchId_idx" ON "LearningPattern"("matchId");

-- CreateIndex
CREATE INDEX "LearningPattern_isCorrect_idx" ON "LearningPattern"("isCorrect");

-- CreateIndex
CREATE INDEX "LearningPattern_createdAt_idx" ON "LearningPattern"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SystemConfig_key_key" ON "SystemConfig"("key");

-- CreateIndex
CREATE INDEX "SystemConfig_key_idx" ON "SystemConfig"("key");
