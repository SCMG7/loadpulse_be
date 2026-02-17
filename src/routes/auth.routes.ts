import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { authService } from '../services/auth.service.js';

const registerSchema = z.object({ email: z.string().email(), password: z.string().min(8), name: z.string().min(2) });
const loginSchema = z.object({ email: z.string().email(), password: z.string() });

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/register', async (request, reply) => {
    try {
      const data = registerSchema.parse(request.body);
      const result = await authService.register(data);
      const token = fastify.jwt.sign({ userId: result.user.id, email: result.user.email, role: 'USER' });
      return reply.status(201).send({ ...result, token });
    } catch (error: any) {
      if (error.message.includes('already exists')) return reply.status(409).send({ error: error.message });
      throw error;
    }
  });

  fastify.post('/login', async (request, reply) => {
    try {
      const data = loginSchema.parse(request.body);
      const result = await authService.login(data);
      const token = fastify.jwt.sign({ userId: result.user.id, email: result.user.email, role: result.user.role });
      return { ...result, token };
    } catch (error: any) {
      return reply.status(401).send({ error: error.message });
    }
  });

  fastify.post('/verify-email', async (request, reply) => {
    try {
      const { code } = request.body as { code: string };
      if (!code) return reply.status(400).send({ error: 'Verification code is required' });
      const result = await authService.verifyEmail(code);
      return result;
    } catch (error: any) {
      return reply.status(400).send({ error: error.message });
    }
  });

  fastify.post('/resend-verification', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    try {
      const result = await authService.resendVerification(request.user.userId);
      return result;
    } catch (error: any) {
      if (error.message.includes('already verified')) return reply.status(400).send({ error: error.message });
      if (error.message.includes('Please wait')) return reply.status(429).send({ error: error.message });
      throw error;
    }
  });

  fastify.get('/me', { onRequest: [fastify.authenticate] }, async (request: any) => {
    return authService.getProfile(request.user.userId);
  });

  fastify.put('/change-password', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    try {
      const { currentPassword, newPassword } = request.body as { currentPassword: string; newPassword: string };
      if (!currentPassword || !newPassword) return reply.status(400).send({ error: 'Both current and new password are required' });
      if (newPassword.length < 8) return reply.status(400).send({ error: 'New password must be at least 8 characters' });
      return await authService.changePassword(request.user.userId, currentPassword, newPassword);
    } catch (error: any) {
      if (error.message.includes('incorrect')) return reply.status(400).send({ error: error.message });
      throw error;
    }
  });

  fastify.delete('/account', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    try {
      const { password } = request.body as { password: string };
      if (!password) return reply.status(400).send({ error: 'Password is required to delete your account' });
      return await authService.deleteAccount(request.user.userId, password);
    } catch (error: any) {
      if (error.message.includes('incorrect')) return reply.status(400).send({ error: error.message });
      throw error;
    }
  });

  fastify.post('/api-keys', { onRequest: [fastify.authenticate] }, async (request: any) => {
    const { name, permissions } = request.body as { name: string; permissions?: string[] };
    return authService.generateApiKey(request.user.userId, name, permissions);
  });

  fastify.get('/api-keys', { onRequest: [fastify.authenticate] }, async (request: any) => {
    return authService.listApiKeys(request.user.userId);
  });

  fastify.delete('/api-keys/:keyId', { onRequest: [fastify.authenticate] }, async (request: any, reply) => {
    try {
      return await authService.revokeApiKey(request.user.userId, request.params.keyId);
    } catch (error: any) {
      return reply.status(404).send({ error: error.message });
    }
  });
};

