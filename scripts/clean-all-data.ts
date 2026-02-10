import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function cleanAllData() {
  console.log('🧹 Cleaning ALL uploaded files and reconciliations...\n');

  try {
    // Get all files
    const allFiles = await prisma.uploadedFile.findMany({
      orderBy: { uploadedAt: 'desc' }
    });

    console.log(`📁 Found ${allFiles.length} files:`);
    allFiles.forEach((file, i) => {
      console.log(`  ${i+1}. ${file.originalName} (${file.fileType}) - ${file.uploadedAt.toISOString()}`);
    });

    if (allFiles.length === 0) {
      console.log('\n✅ No files to delete');
      return;
    }

    const fileIds = allFiles.map(f => f.id);

    // Get all reconciliations
    const reconciliations = await prisma.reconciliation.findMany();
    console.log(`\n🔗 Found ${reconciliations.length} reconciliations`);

    // Delete all matches
    const matchCount = await prisma.match.deleteMany({});
    console.log(`\n✓ Deleted ${matchCount.count} matches`);

    // Delete all suspense items
    const suspenseCount = await prisma.suspenseItem.deleteMany({});
    console.log(`✓ Deleted ${suspenseCount.count} suspense items`);

    // Delete all audit logs
    const auditCount = await prisma.auditLog.deleteMany({});
    console.log(`✓ Deleted ${auditCount.count} audit logs`);

    // Delete all reconciliations
    const reconCount = await prisma.reconciliation.deleteMany({});
    console.log(`✓ Deleted ${reconCount.count} reconciliations`);

    // Delete all transactions
    const bankTxCount = await prisma.bankTransaction.deleteMany({});
    console.log(`✓ Deleted ${bankTxCount.count} bank transactions`);

    const accTxCount = await prisma.accountingTransaction.deleteMany({});
    console.log(`✓ Deleted ${accTxCount.count} accounting transactions`);

    // Delete all files
    const fileCount = await prisma.uploadedFile.deleteMany({});
    console.log(`✓ Deleted ${fileCount.count} uploaded files`);

    console.log('\n✅ Cleanup complete! Database is clean. You can now upload new files.\n');

  } catch (error) {
    console.error('❌ Error during cleanup:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

cleanAllData();
