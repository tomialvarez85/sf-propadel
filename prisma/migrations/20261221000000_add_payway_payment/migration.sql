-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "pagadoEn" TIMESTAMP(3),
ADD COLUMN     "paywayChargeId" TEXT,
ADD COLUMN     "paywayCuotas" INTEGER,
ADD COLUMN     "paywayOperationId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Order_paywayOperationId_key" ON "Order"("paywayOperationId");
