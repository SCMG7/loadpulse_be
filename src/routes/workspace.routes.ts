import { FastifyPluginAsync } from 'fastify';
import { nanoid } from 'nanoid';
import { prisma } from '../lib/prisma.js';

export const workspaceRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const workspaces = await prisma.workspaceMember.findMany({
      where: { userId: request.user.userId },
      include: {
        workspace: {
          include: { _count: { select: { members: true, tests: true, testRuns: true } } },
        },
      },
    });
    return workspaces.map(w => ({
      ...w.workspace,
      role: w.role,
      memberCount: w.workspace._count.members,
      testCount: w.workspace._count.tests,
      runCount: w.workspace._count.testRuns,
    }));
  });

  fastify.get('/:slug', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const workspace = await prisma.workspace.findUnique({
      where: { slug: request.params.slug },
      include: {
        members: { include: { user: { select: { id: true, name: true, email: true, avatar: true } } } },
        _count: { select: { tests: true, testRuns: true } },
      },
    });
    if (!workspace) return reply.status(404).send({ error: 'Workspace not found' });

    const membership = workspace.members.find(m => m.userId === request.user.userId);
    if (!membership) return reply.status(403).send({ error: 'Access denied' });

    return { ...workspace, userRole: membership.role };
  });

  fastify.post('/', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const { name, description } = request.body as { name: string; description?: string };
    const slug = `${name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')}-${nanoid(6)}`;

    const workspace = await prisma.workspace.create({
      data: {
        name,
        slug,
        description,
        members: { create: { userId: request.user.userId, role: 'OWNER' } },
      },
    });
    return reply.status(201).send(workspace);
  });

  fastify.put('/:slug', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const workspace = await prisma.workspace.findUnique({ where: { slug: request.params.slug } });
    if (!workspace) return reply.status(404).send({ error: 'Workspace not found' });

    const membership = await prisma.workspaceMember.findFirst({
      where: { userId: request.user.userId, workspaceId: workspace.id },
    });
    if (!membership || !['OWNER', 'ADMIN'].includes(membership.role)) {
      return reply.status(403).send({ error: 'Access denied' });
    }

    const { name, description, settings } = request.body;
    return prisma.workspace.update({
      where: { id: workspace.id },
      data: { ...(name && { name }), ...(description !== undefined && { description }), ...(settings && { settings }) },
    });
  });

  fastify.delete('/:slug', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const workspace = await prisma.workspace.findUnique({ where: { slug: request.params.slug } });
    if (!workspace) return reply.status(404).send({ error: 'Workspace not found' });

    const membership = await prisma.workspaceMember.findFirst({
      where: { userId: request.user.userId, workspaceId: workspace.id, role: 'OWNER' },
    });
    if (!membership) return reply.status(403).send({ error: 'Only owners can delete workspaces' });

    await prisma.workspace.delete({ where: { id: workspace.id } });
    return { success: true };
  });

  fastify.post('/:slug/members', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const workspace = await prisma.workspace.findUnique({ where: { slug: request.params.slug } });
    if (!workspace) return reply.status(404).send({ error: 'Workspace not found' });

    const { email, role } = request.body as { email: string; role: string };
    const userToInvite = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!userToInvite) return reply.status(404).send({ error: 'User not found' });

    const newMember = await prisma.workspaceMember.create({
      data: { userId: userToInvite.id, workspaceId: workspace.id, role: role as any },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    return reply.status(201).send(newMember);
  });

  // Change member role
  fastify.put('/:slug/members/:memberId', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const workspace = await prisma.workspace.findUnique({ where: { slug: request.params.slug } });
    if (!workspace) return reply.status(404).send({ error: 'Workspace not found' });

    const membership = await prisma.workspaceMember.findFirst({
      where: { userId: request.user.userId, workspaceId: workspace.id },
    });
    if (!membership || !['OWNER', 'ADMIN'].includes(membership.role)) {
      return reply.status(403).send({ error: 'Access denied' });
    }

    const target = await prisma.workspaceMember.findFirst({
      where: { id: request.params.memberId, workspaceId: workspace.id },
    });
    if (!target) return reply.status(404).send({ error: 'Member not found' });
    if (target.role === 'OWNER') return reply.status(400).send({ error: 'Cannot change the owner role' });

    const { role } = request.body as { role: string };
    const updated = await prisma.workspaceMember.update({
      where: { id: target.id },
      data: { role: role as any },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    return updated;
  });

  // Remove member
  fastify.delete('/:slug/members/:memberId', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    const workspace = await prisma.workspace.findUnique({ where: { slug: request.params.slug } });
    if (!workspace) return reply.status(404).send({ error: 'Workspace not found' });

    const membership = await prisma.workspaceMember.findFirst({
      where: { userId: request.user.userId, workspaceId: workspace.id },
    });
    if (!membership || !['OWNER', 'ADMIN'].includes(membership.role)) {
      return reply.status(403).send({ error: 'Access denied' });
    }

    const target = await prisma.workspaceMember.findFirst({
      where: { id: request.params.memberId, workspaceId: workspace.id },
    });
    if (!target) return reply.status(404).send({ error: 'Member not found' });
    if (target.role === 'OWNER') return reply.status(400).send({ error: 'Cannot remove the workspace owner' });

    await prisma.workspaceMember.delete({ where: { id: target.id } });
    return { success: true };
  });
};

