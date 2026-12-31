-- CreateTable
CREATE TABLE "AlertState" (
    "key" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3) NOT NULL,
    "suppressedCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AlertState_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PendingAlert" (
    "key" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingAlert_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "PendingAlert_createdAt_idx" ON "PendingAlert"("createdAt");
