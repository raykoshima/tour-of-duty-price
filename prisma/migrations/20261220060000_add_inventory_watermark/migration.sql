-- CreateTable
CREATE TABLE "InventoryWatermark" (
    "source" TEXT NOT NULL,
    "lastAssetId" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryWatermark_pkey" PRIMARY KEY ("source")
);
