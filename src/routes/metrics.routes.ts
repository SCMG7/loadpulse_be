import { FastifyPluginAsync } from 'fastify';
import { prisma } from '../lib/prisma.js';

export const metricsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/dashboard', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const { workspaceId, period = '30d' } = request.query;
    const userWorkspaces = await prisma.workspaceMember.findMany({
      where: { userId: request.user.userId },
      select: { workspaceId: true },
    });
    const workspaceIds = workspaceId ? [workspaceId] : userWorkspaces.map(w => w.workspaceId);

    const days = parseInt(period.replace('d', ''), 10);
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    // Get this week's date
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() - 7);

    const [totalTests, activeTests, totalRuns, runsThisWeek, completedRuns, failedRuns, recentRuns] = await Promise.all([
      prisma.test.count({ where: { workspaceId: { in: workspaceIds } } }),
      prisma.test.count({ where: { workspaceId: { in: workspaceIds }, status: 'READY' } }),
      prisma.testRun.count({ where: { workspaceId: { in: workspaceIds }, createdAt: { gte: startDate } } }),
      prisma.testRun.count({ where: { workspaceId: { in: workspaceIds }, createdAt: { gte: weekStart } } }),
      prisma.testRun.count({ where: { workspaceId: { in: workspaceIds }, createdAt: { gte: startDate }, status: 'COMPLETED' } }),
      prisma.testRun.count({ where: { workspaceId: { in: workspaceIds }, createdAt: { gte: startDate }, status: 'FAILED' } }),
      prisma.testRun.findMany({
        where: { workspaceId: { in: workspaceIds }, status: 'COMPLETED', createdAt: { gte: startDate } },
        select: { metrics: true, duration: true, totalRequests: true, successfulRequests: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    let avgLatency = 0;
    if (recentRuns.length > 0) {
      let sum = 0;
      for (const run of recentRuns) {
        const metrics = run.metrics as any;
        if (metrics?.httpReqDuration?.avg) sum += metrics.httpReqDuration.avg;
      }
      avgLatency = sum / recentRuns.length;
    }

    const user = await prisma.user.findUnique({
      where: { id: request.user.userId },
      select: { vuMinutesUsed: true, vuMinutesLimit: true },
    });

    return {
      overview: {
        totalTests,
        activeTests,
        totalRuns,
        runsThisWeek,
        completedRuns,
        failedRuns,
        successRate: totalRuns > 0 ? ((completedRuns / totalRuns) * 100).toFixed(1) : 0,
        avgLatency: avgLatency.toFixed(2),
      },
      usage: {
        vuMinutesUsed: user?.vuMinutesUsed || 0,
        vuMinutesLimit: user?.vuMinutesLimit || 0,
        percentUsed: user ? ((user.vuMinutesUsed / user.vuMinutesLimit) * 100).toFixed(1) : 0,
      },
      chart: { labels: [], data: [] },
    };
  });

  fastify.get('/export/:runId', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const run = await prisma.testRun.findUnique({
      where: { id: request.params.runId },
      include: { test: { select: { name: true } } },
    });
    if (!run) return reply.status(404).send({ error: 'Test run not found' });

    const metrics = run.metrics as any;
    const csv = [
      'Metric,Value',
      `Test Name,${run.test.name}`,
      `Run Number,${run.runNumber}`,
      `Status,${run.status}`,
      `Duration (s),${run.duration || 0}`,
      `Total Requests,${run.totalRequests}`,
      `Successful Requests,${run.successfulRequests}`,
      `Failed Requests,${run.failedRequests}`,
      `Avg Latency (ms),${metrics?.httpReqDuration?.avg || 0}`,
      `P95 Latency (ms),${metrics?.httpReqDuration?.p95 || 0}`,
      `P99 Latency (ms),${metrics?.httpReqDuration?.p99 || 0}`,
    ].join('\n');

    reply.header('Content-Type', 'text/csv');
    reply.header('Content-Disposition', `attachment; filename="loadpulse-run-${run.runNumber}.csv"`);
    return csv;
  });
};

