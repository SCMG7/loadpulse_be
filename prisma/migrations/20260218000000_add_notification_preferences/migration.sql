-- AlterTable
ALTER TABLE "users" ADD COLUMN "notifyTestCompleted" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN "notifyTestFailed" BOOLEAN NOT NULL DEFAULT true;
