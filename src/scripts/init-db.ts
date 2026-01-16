import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🔧 Initializing database...');

  const hashedPassword = await bcrypt.hash('admin123', 10);
  
  const admin = await prisma.user.upsert({
    where: { email: 'admin@rapprochement.tn' },
    update: {},
    create: {
      email: 'admin@rapprochement.tn',
      username: 'admin',
      password: hashedPassword,
      name: 'Administrator',
      role: 'admin',
    },
  });

  console.log('✅ Admin user created:', admin.email);
  console.log('   Password: admin123');

  const testPassword = await bcrypt.hash('test123', 10);
  
  const testUser = await prisma.user.upsert({
    where: { email: 'test@rapprochement.tn' },
    update: {},
    create: {
      email: 'test@rapprochement.tn',
      username: 'testuser',
      password: testPassword,
      name: 'Test User',
      role: 'user',
    },
  });

  console.log('✅ Test user created:', testUser.email);
  console.log('   Password: test123');
  console.log('\n🎉 Database initialization complete!');
}

main()
  .catch((e) => {
    console.error('❌ Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
