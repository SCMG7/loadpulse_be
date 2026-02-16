import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { ExecutorType, HttpMethod, AuthType } from '@prisma/client';

const createTestSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().optional(),
  targetUrl: z.string().url(),
  method: z.nativeEnum(HttpMethod).default('GET'),
  headers: z.record(z.string()).optional().default({}),
  body: z.string().optional(),
  authType: z.nativeEnum(AuthType).default('NONE'),
  authConfig: z.object({}).passthrough().optional().default({}),
  executorType: z.nativeEnum(ExecutorType).default('CONSTANT_VUS'),
  executorConfig: z.object({}).passthrough(),
  thresholds: z.array(z.any()).optional().default([]),
  workspaceId: z.string(),
});

export const testRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const { workspaceId, status, page = 1, limit = 20 } = request.query;
    const userWorkspaces = await prisma.workspaceMember.findMany({
      where: { userId: request.user.userId },
      select: { workspaceId: true },
    });
    const workspaceIds = userWorkspaces.map(w => w.workspaceId);

    const where: any = { workspaceId: workspaceId || { in: workspaceIds } };
    if (status) where.status = status;

    const [tests, total] = await Promise.all([
      prisma.test.findMany({
        where,
        include: {
          _count: { select: { testRuns: true } },
          testRuns: { take: 1, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, createdAt: true } },
        },
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.test.count({ where }),
    ]);

    return {
      tests: tests.map(t => ({ ...t, runCount: t._count.testRuns, lastRun: t.testRuns[0] || null })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  });

  fastify.get('/:testId', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const test = await prisma.test.findUnique({
      where: { id: request.params.testId },
      include: {
        workspace: { select: { id: true, name: true, slug: true } },
        user: { select: { id: true, name: true, email: true } },
        _count: { select: { testRuns: true } },
        testRuns: { take: 5, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!test) return reply.status(404).send({ error: 'Test not found' });
    return { ...test, runCount: test._count.testRuns, recentRuns: test.testRuns };
  });

  fastify.post('/', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const data = createTestSchema.parse(request.body);
    const membership = await prisma.workspaceMember.findFirst({
      where: { userId: request.user.userId, workspaceId: data.workspaceId },
    });
    if (!membership) return reply.status(403).send({ error: 'Access denied' });

    const test = await prisma.test.create({
      data: { ...data, userId: request.user.userId, status: 'DRAFT' },
      include: { workspace: { select: { id: true, name: true, slug: true } } },
    });
    return reply.status(201).send(test);
  });

  fastify.put('/:testId', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const existing = await prisma.test.findUnique({ where: { id: request.params.testId } });
    if (!existing) return reply.status(404).send({ error: 'Test not found' });

    const test = await prisma.test.update({
      where: { id: request.params.testId },
      data: request.body,
    });
    return test;
  });

  fastify.delete('/:testId', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const existing = await prisma.test.findUnique({ where: { id: request.params.testId } });
    if (!existing) return reply.status(404).send({ error: 'Test not found' });
    await prisma.test.delete({ where: { id: request.params.testId } });
    return { success: true };
  });

  fastify.post('/:testId/duplicate', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const existing = await prisma.test.findUnique({ where: { id: request.params.testId } });
    if (!existing) return reply.status(404).send({ error: 'Test not found' });

    const { id, createdAt, updatedAt, ...testData } = existing;
    const newTest = await prisma.test.create({
      data: { ...testData, name: `${existing.name} (Copy)`, userId: request.user.userId, status: 'DRAFT' } as any,
    });
    return reply.status(201).send(newTest);
  });
};

