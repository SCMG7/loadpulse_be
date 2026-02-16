import { FastifyPluginAsync } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { queueTestRun } from '../lib/queue.js';

export const testRunRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const { workspaceId, testId, status, page = 1, limit = 20 } = request.query;
    const userWorkspaces = await prisma.workspaceMember.findMany({
      where: { userId: request.user.userId },
      select: { workspaceId: true },
    });
    const workspaceIds = userWorkspaces.map(w => w.workspaceId);

    const where: any = { workspaceId: workspaceId || { in: workspaceIds } };
    if (testId) where.testId = testId;
    if (status) where.status = status;

    const [runs, total] = await Promise.all([
      prisma.testRun.findMany({
        where,
        include: { test: { select: { id: true, name: true, targetUrl: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.testRun.count({ where }),
    ]);

    return { runs, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  });

  fastify.get('/:runId', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const run = await prisma.testRun.findUnique({
      where: { id: request.params.runId },
      include: {
        test: { select: { id: true, name: true, targetUrl: true, method: true, executorType: true } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (!run) return reply.status(404).send({ error: 'Test run not found' });
    return run;
  });

  fastify.post('/', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const { testId, region = 'default' } = request.body;
    const test = await prisma.test.findUnique({ where: { id: testId } });
    if (!test) return reply.status(404).send({ error: 'Test not found' });

    // Don't allow running archived tests
    if (test.status === 'ARCHIVED') {
      return reply.status(400).send({ error: 'Cannot run archived test. Please restore it first.' });
    }

    const user = await prisma.user.findUnique({ where: { id: request.user.userId } });
    if (user && user.vuMinutesUsed >= user.vuMinutesLimit) {
      return reply.status(402).send({ error: 'VU minutes limit reached' });
    }

    const lastRun = await prisma.testRun.findFirst({ where: { testId }, orderBy: { runNumber: 'desc' } });
    const testRun = await prisma.testRun.create({
      data: {
        testId,
        workspaceId: test.workspaceId,
        userId: request.user.userId,
        runNumber: (lastRun?.runNumber || 0) + 1,
        status: 'QUEUED',
        region,
        triggeredBy: 'MANUAL',
      },
      include: { test: { select: { id: true, name: true, targetUrl: true } } },
    });

    // Auto-promote DRAFT tests to READY when first run
    if (test.status === 'DRAFT') {
      await prisma.test.update({
        where: { id: testId },
        data: { status: 'READY' },
      });
    }

    await queueTestRun({
      testRunId: testRun.id,
      testId,
      workspaceId: test.workspaceId,
      userId: request.user.userId,
    });

    return reply.status(201).send(testRun);
  });

  fastify.post('/:runId/cancel', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const run = await prisma.testRun.findUnique({ where: { id: request.params.runId } });
    if (!run) return reply.status(404).send({ error: 'Test run not found' });
    if (!['PENDING', 'QUEUED', 'RUNNING'].includes(run.status)) {
      return reply.status(400).send({ error: 'Test run cannot be cancelled' });
    }

    const updatedRun = await prisma.testRun.update({
      where: { id: request.params.runId },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    });
    return updatedRun;
  });

  fastify.get('/:runId/metrics', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const run = await prisma.testRun.findUnique({
      where: { id: request.params.runId },
      select: { metrics: true, thresholdsResult: true, duration: true, totalRequests: true, successfulRequests: true, failedRequests: true, vuMinutes: true },
    });
    if (!run) return reply.status(404).send({ error: 'Test run not found' });

    return {
      summary: {
        duration: run.duration,
        totalRequests: run.totalRequests,
        successfulRequests: run.successfulRequests,
        failedRequests: run.failedRequests,
        successRate: run.totalRequests > 0 ? ((run.successfulRequests / run.totalRequests) * 100).toFixed(2) + '%' : 'N/A',
        vuMinutes: run.vuMinutes,
      },
      metrics: run.metrics,
      thresholds: run.thresholdsResult,
    };
  });
};

