import { Queue, Worker, Job } from 'bullmq';
import { redis } from './redis.js';
import { prisma } from './prisma.js';
import { k6Executor } from '../services/k6-executor.service.js';
import { emailService } from '../services/email.service.js';

export const testQueue = new Queue('test-execution', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: 100,
    removeOnFail: 50,
  },
});

interface TestJobData {
  testRunId: string;
  testId: string;
  workspaceId: string;
  userId: string;
}

export async function queueTestRun(data: TestJobData): Promise<Job<TestJobData>> {
  const job = await testQueue.add('execute-test', data, { jobId: data.testRunId });
  console.log(`📋 Queued test run: ${data.testRunId}`);
  return job;
}

async function sendRunNotification(userId: string, testRunId: string, testName: string, runNumber: number, status: 'COMPLETED' | 'FAILED', result?: any, errorMessage?: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, name: true, notifyTestCompleted: true, notifyTestFailed: true },
    });
    if (!user) return;

    const emailData = {
      testName,
      runNumber,
      runId: testRunId,
      duration: result?.duration,
      totalRequests: result?.metrics?.totalRequests,
      successfulRequests: result?.metrics?.successfulRequests,
      failedRequests: result?.metrics?.failedRequests,
      errorMessage,
    };

    if (status === 'COMPLETED' && user.notifyTestCompleted) {
      await emailService.sendTestCompletedEmail(user.email, user.name, emailData);
    } else if (status === 'FAILED' && user.notifyTestFailed) {
      await emailService.sendTestFailedEmail(user.email, user.name, emailData);
    }
  } catch (err) {
    console.error('Failed to send notification email:', err);
  }
}

export const testWorker = new Worker<TestJobData>(
  'test-execution',
  async (job) => {
    const { testRunId, testId } = job.data;
    console.log(`🚀 Starting test execution: ${testRunId}`);

    try {
      await prisma.testRun.update({
        where: { id: testRunId },
        data: { status: 'RUNNING', startedAt: new Date() },
      });

      const test = await prisma.test.findUnique({ where: { id: testId } });
      if (!test) throw new Error(`Test not found: ${testId}`);

      const testRun = await prisma.testRun.findUnique({ where: { id: testRunId }, select: { runNumber: true } });
      const result = await k6Executor.executeTest(test, testRunId);

      await prisma.testRun.update({
        where: { id: testRunId },
        data: {
          status: result.success ? 'COMPLETED' : 'FAILED',
          finishedAt: new Date(),
          duration: result.duration,
          totalRequests: result.metrics.totalRequests,
          successfulRequests: result.metrics.successfulRequests,
          failedRequests: result.metrics.failedRequests,
          metrics: result.metrics,
          thresholdsPassed: result.thresholdsPassed,
          thresholdsResult: result.thresholdsResult,
          vuMinutes: result.vuMinutes,
          logs: result.logs,
        },
      });

      await prisma.user.update({
        where: { id: job.data.userId },
        data: { vuMinutesUsed: { increment: Math.ceil(result.vuMinutes) } },
      });

      const status = result.success ? 'COMPLETED' as const : 'FAILED' as const;
      await sendRunNotification(job.data.userId, testRunId, test.name, testRun?.runNumber || 0, status, result);

      console.log(`✅ Test completed: ${testRunId}`);
      return result;
    } catch (error: any) {
      console.error(`❌ Test failed: ${testRunId}`, error);
      await prisma.testRun.update({
        where: { id: testRunId },
        data: {
          status: 'FAILED',
          finishedAt: new Date(),
          errors: [{ message: error.message, timestamp: new Date().toISOString() }],
        },
      });

      const test = await prisma.test.findUnique({ where: { id: testId }, select: { name: true } });
      const testRun = await prisma.testRun.findUnique({ where: { id: testRunId }, select: { runNumber: true } });
      await sendRunNotification(job.data.userId, testRunId, test?.name || 'Unknown', testRun?.runNumber || 0, 'FAILED', undefined, error.message);

      throw error;
    }
  },
  { connection: redis, concurrency: 5 }
);

testWorker.on('completed', (job) => console.log(`✅ Job ${job.id} completed`));
testWorker.on('failed', (job, err) => console.error(`❌ Job ${job?.id} failed:`, err.message));

