import { PrismaClient, Plan, UserRole, WorkspaceRole, ExecutorType, HttpMethod, TestStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...');

  // Create demo user
  const passwordHash = await bcrypt.hash('demo123', 12);
  
  const demoUser = await prisma.user.upsert({
    where: { email: 'demo@loadpulse.io' },
    update: {},
    create: {
      email: 'demo@loadpulse.io',
      passwordHash,
      name: 'Demo User',
      role: UserRole.USER,
      plan: Plan.PRO,
      vuMinutesLimit: 50000,
      emailVerified: true,
    },
  });

  console.log('✅ Created demo user:', demoUser.email);

  // Create admin user
  const adminHash = await bcrypt.hash('admin123', 12);
  
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@loadpulse.io' },
    update: {},
    create: {
      email: 'admin@loadpulse.io',
      passwordHash: adminHash,
      name: 'Admin User',
      role: UserRole.ADMIN,
      plan: Plan.ENTERPRISE,
      vuMinutesLimit: 999999,
      emailVerified: true,
    },
  });

  console.log('✅ Created admin user:', adminUser.email);

  // Create demo workspace
  const workspace = await prisma.workspace.upsert({
    where: { slug: 'demo-workspace' },
    update: {},
    create: {
      name: 'Demo Workspace',
      slug: 'demo-workspace',
      description: 'A demo workspace for testing LoadPulse features',
    },
  });

  console.log('✅ Created demo workspace:', workspace.name);

  // Add users to workspace
  await prisma.workspaceMember.upsert({
    where: {
      userId_workspaceId: {
        userId: demoUser.id,
        workspaceId: workspace.id,
      },
    },
    update: {},
    create: {
      userId: demoUser.id,
      workspaceId: workspace.id,
      role: WorkspaceRole.OWNER,
    },
  });

  // Create sample tests
  const sampleTests = [
    {
      name: 'API Health Check',
      description: 'Simple health check endpoint test',
      targetUrl: 'https://httpbin.org/get',
      method: HttpMethod.GET,
      executorType: ExecutorType.CONSTANT_VUS,
      executorConfig: { vus: 10, duration: '30s' },
      thresholds: [
        { metric: 'http_req_duration', operator: '<', value: 500, percentile: 'p95' },
      ],
      status: TestStatus.READY,
    },
    {
      name: 'POST Request Load Test',
      description: 'Test POST endpoint with JSON body',
      targetUrl: 'https://httpbin.org/post',
      method: HttpMethod.POST,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'LoadPulse Test' }),
      executorType: ExecutorType.RAMPING_VUS,
      executorConfig: {
        stages: [
          { duration: '30s', target: 10 },
          { duration: '1m', target: 50 },
          { duration: '30s', target: 0 },
        ],
      },
      thresholds: [],
      status: TestStatus.READY,
    },
  ];

  for (const testData of sampleTests) {
    await prisma.test.create({
      data: {
        ...testData,
        headers: testData.headers || {},
        userId: demoUser.id,
        workspaceId: workspace.id,
      },
    });
    console.log('✅ Created sample test:', testData.name);
  }

  console.log('\n🎉 Database seeding completed!');
  console.log('\n📝 Demo credentials:');
  console.log('   Email: demo@loadpulse.io');
  console.log('   Password: demo123');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

