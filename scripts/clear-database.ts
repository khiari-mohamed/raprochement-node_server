/**
 * Clear all data from the database
 * Run with: npx ts-node scripts/clear-database.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function clearDatabase() {
  console.log('🗑️  Clearing database...\n');

  try {
    // Delete in correct order (respecting foreign keys)
    console.log('Deleting matches...');
    const matches = await prisma.match.deleteMany();
    console.log(`✓ Deleted ${matches.count} matches`);

    console.log('Deleting suspense items...');
    const suspense = await prisma.suspenseItem.deleteMany();
    console.log(`✓ Deleted ${suspense.count} suspense items`);

    console.log('Deleting reconciliations...');
    const reconciliations = await prisma.reconciliation.deleteMany();
    console.log(`✓ Deleted ${reconciliations.count} reconciliations`);

    console.log('Deleting bank transactions...');
    const bankTx = await prisma.bankTransaction.deleteMany();
    console.log(`✓ Deleted ${bankTx.count} bank transactions`);

    console.log('Deleting accounting transactions...');
    const accTx = await prisma.accountingTransaction.deleteMany();
    console.log(`✓ Deleted ${accTx.count} accounting transactions`);

    console.log('Deleting uploaded files...');
    const files = await prisma.uploadedFile.deleteMany();
    console.log(`✓ Deleted ${files.count} uploaded files`);

    console.log('Deleting audit logs...');
    const logs = await prisma.auditLog.deleteMany();
    console.log(`✓ Deleted ${logs.count} audit logs`);

    console.log('\n✅ Database cleared successfully!');
  } catch (error) {
    console.error('❌ Error clearing database:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

clearDatabase();
