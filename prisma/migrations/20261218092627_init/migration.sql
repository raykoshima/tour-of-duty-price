-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('usd', 'ref');

-- CreateTable
CREATE TABLE "PriceRecord" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "currency" "Currency",
    "cents" INTEGER,
    "keys" INTEGER,
    "metal" DOUBLE PRECISION,
    "stock" INTEGER,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuildSettings" (
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuildSettings_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "Credential" (
    "name" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Credential_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "PriceRecord_source_item_observedAt_idx" ON "PriceRecord"("source", "item", "observedAt" DESC);
