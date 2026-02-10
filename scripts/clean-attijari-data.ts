import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function cleanAttijariData() {
  console.log('🧹 Cleaning Attijari uploaded files and reconciliations...\n');

  try {
    // Get all Attijari files
    const attijariFiles = await prisma.uploadedFile.findMany({
      where: {
        OR: [
          { originalName: { contains: 'attijari', mode: 'insensitive' } },
          { originalName: { contains: 'bank', mode: 'insensitive' } },
          { originalName: { contains: 'accounting', mode: 'insensitive' } },
          { originalName: { contains: 'compta', mode: 'insensitive' } },
        ]
      }
    });

    console.log(`📁 Found ${attijariFiles.length} files to delete`);
    
    for (const file of attijariFiles) {
      console.log(`  - ${file.originalName} (${file.fileType})`);
    }

    if (attijariFiles.length === 0) {
      console.log('\n✅ No files to delete');
      return;
    }

    const fileIds = attijariFiles.map(f => f.id);

    // Delete reconciliations using these files
    const reconciliations = await prisma.reconciliation.findMany({
      where: {
        OR: [
          { bankFileId: { in: fileIds } },
          { accountingFileId: { in: fileIds } }
        ]
      }
    });

    console.log(`\n🔗 Found ${reconciliations.length} reconciliations to delete`);

    for (const recon of reconciliations) {
      // Delete matches
      const matchCount = await prisma.match.deleteMany({
        where: { reconciliationId: recon.id }
      });
      console.log(`  ✓ Deleted ${matchCount.count} matches for reconciliation ${recon.id}`);

      // Delete suspense items
      const suspenseCount = await prisma.suspenseItem.deleteMany({
        where: { reconciliationId: recon.id }
      });
      console.log(`  ✓ Deleted ${suspenseCount.count} suspense items`);

      // Delete audit logs
      await prisma.auditLog.deleteMany({
        where: { reconciliationId: recon.id }
      });
    }

    // Delete reconciliations
    const reconCount = await prisma.reconciliation.deleteMany({
      where: { id: { in: reconciliations.map(r => r.id) } }
    });
    console.log(`\n✓ Deleted ${reconCount.count} reconciliations`);

    // Delete transactions
    const bankTxCount = await prisma.bankTransaction.deleteMany({
      where: { fileId: { in: fileIds } }
    });
    console.log(`✓ Deleted ${bankTxCount.count} bank transactions`);

    const accTxCount = await prisma.accountingTransaction.deleteMany({
      where: { fileId: { in: fileIds } }
    });
    console.log(`✓ Deleted ${accTxCount.count} accounting transactions`);

    // Delete files
    const fileCount = await prisma.uploadedFile.deleteMany({
      where: { id: { in: fileIds } }
    });
    console.log(`✓ Deleted ${fileCount.count} uploaded files`);

    console.log('\n✅ Cleanup complete! You can now upload new files.\n');

  } catch (error) {
    console.error('❌ Error during cleanup:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

cleanAttijariData();
