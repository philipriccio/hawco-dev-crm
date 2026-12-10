CREATE TABLE "ContactRepresentation" (
  "id" TEXT NOT NULL,
  "writerId" TEXT NOT NULL,
  "representativeId" TEXT NOT NULL,
  "role" "ContactType" NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContactRepresentation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ContactRepresentation_role_check" CHECK ("role" IN ('AGENT', 'MANAGER')),
  CONSTRAINT "ContactRepresentation_not_self_check" CHECK ("writerId" <> "representativeId")
);
CREATE UNIQUE INDEX "ContactRepresentation_writerId_representativeId_role_key" ON "ContactRepresentation"("writerId", "representativeId", "role");
CREATE INDEX "ContactRepresentation_representativeId_idx" ON "ContactRepresentation"("representativeId");
ALTER TABLE "ContactRepresentation" ADD CONSTRAINT "ContactRepresentation_writerId_fkey" FOREIGN KEY ("writerId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactRepresentation" ADD CONSTRAINT "ContactRepresentation_representativeId_fkey" FOREIGN KEY ("representativeId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
