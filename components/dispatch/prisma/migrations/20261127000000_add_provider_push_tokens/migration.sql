-- CreateTable
CREATE TABLE "provider_push_tokens" (
    "token" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "platform" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_push_tokens_pkey" PRIMARY KEY ("token")
);

-- CreateIndex
CREATE INDEX "provider_push_tokens_providerId_idx" ON "provider_push_tokens"("providerId");

-- AddForeignKey
ALTER TABLE "provider_push_tokens" ADD CONSTRAINT "provider_push_tokens_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
