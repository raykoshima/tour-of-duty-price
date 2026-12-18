-- CreateTable
CREATE TABLE "SourceState" (
    "source" TEXT NOT NULL,
    "nextPollAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceState_pkey" PRIMARY KEY ("source")
);
