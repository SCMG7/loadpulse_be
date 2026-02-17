import { FastifyPluginAsync } from 'fastify';
import { prisma } from '../lib/prisma.js';

export const userRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/me', { onRequest: [fastify.authenticate] }, async (request: any) => {
    return prisma.user.findUnique({
      where: { id: request.user.userId },
      select: {
        id: true, email: true, name: true, avatar: true, role: true, plan: true,
        vuMinutesUsed: true, vuMinutesLimit: true, planExpiresAt: true, emailVerified: true, createdAt: true,
      },
    });
  });

  fastify.put('/me', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const { name, avatar } = request.body as { name?: string; avatar?: string };
    return prisma.user.update({
      where: { id: request.user.userId },
      data: { ...(name && { name }), ...(avatar && { avatar }) },
      select: { id: true, email: true, name: true, avatar: true, role: true, plan: true },
    });
  });

  fastify.get('/me/notification-preferences', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const user = await prisma.user.findUnique({
      where: { id: request.user.userId },
      select: { notifyTestCompleted: true, notifyTestFailed: true },
    });
    return user;
  });

  fastify.put('/me/notification-preferences', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const { notifyTestCompleted, notifyTestFailed } = request.body as {
      notifyTestCompleted?: boolean;
      notifyTestFailed?: boolean;
    };
    return prisma.user.update({
      where: { id: request.user.userId },
      data: {
        ...(notifyTestCompleted !== undefined && { notifyTestCompleted }),
        ...(notifyTestFailed !== undefined && { notifyTestFailed }),
      },
      select: { notifyTestCompleted: true, notifyTestFailed: true },
    });
  });

  fastify.get('/me/usage', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const user = await prisma.user.findUnique({
      where: { id: request.user.userId },
      select: { vuMinutesUsed: true, vuMinutesLimit: true, plan: true },
    });

    const [testCount, runCount] = await Promise.all([
      prisma.test.count({ where: { userId: request.user.userId } }),
      prisma.testRun.count({ where: { userId: request.user.userId } }),
    ]);

    return {
      plan: user?.plan,
      vuMinutes: {
        used: user?.vuMinutesUsed || 0,
        limit: user?.vuMinutesLimit || 0,
        remaining: (user?.vuMinutesLimit || 0) - (user?.vuMinutesUsed || 0),
      },
      counts: { tests: testCount, runs: runCount },
    };
  });
};

