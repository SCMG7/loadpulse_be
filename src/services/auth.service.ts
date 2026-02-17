import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';
import { prisma } from '../lib/prisma.js';
import { config } from '../config/index.js';
import { emailService } from './email.service.js';

export const authService = {
  async register(data: { email: string; password: string; name: string }) {
    const existing = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (existing) throw new Error('User with this email already exists');

    const passwordHash = await bcrypt.hash(data.password, 12);
    const user = await prisma.user.create({
      data: {
        email: data.email.toLowerCase(),
        passwordHash,
        name: data.name,
        plan: 'FREE',
        vuMinutesLimit: config.plans.FREE.vuMinutesLimit,
      },
    });

    const workspaceSlug = `${data.name.toLowerCase().replace(/\s+/g, '-')}-${nanoid(6)}`;
    const workspace = await prisma.workspace.create({
      data: {
        name: `${data.name}'s Workspace`,
        slug: workspaceSlug,
        members: { create: { userId: user.id, role: 'OWNER' } },
      },
    });

    // Send verification email with 6-digit code
    try {
      const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
      await prisma.emailVerificationToken.create({
        data: {
          token: verificationCode,
          userId: user.id,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
        },
      });
      await emailService.sendVerificationEmail(user.email, user.name, verificationCode);
    } catch (error) {
      console.error('Failed to send verification email during registration:', error);
    }

    return {
      user: { id: user.id, email: user.email, name: user.name, plan: user.plan, emailVerified: false },
      workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug },
    };
  },

  async login(data: { email: string; password: string }) {
    const user = await prisma.user.findUnique({
      where: { email: data.email.toLowerCase() },
      include: { workspaces: { include: { workspace: true } } },
    });

    if (!user) throw new Error('Invalid email or password');
    if (!user.isActive) throw new Error('Account is disabled');

    const isValid = await bcrypt.compare(data.password, user.passwordHash);
    if (!isValid) throw new Error('Invalid email or password');

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

    return {
      user: {
        id: user.id, email: user.email, name: user.name, avatar: user.avatar,
        role: user.role, plan: user.plan,
        vuMinutesUsed: user.vuMinutesUsed, vuMinutesLimit: user.vuMinutesLimit,
      },
      workspaces: user.workspaces.map(w => ({
        id: w.workspace.id, name: w.workspace.name, slug: w.workspace.slug, role: w.role,
      })),
    };
  },

  async getProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { workspaces: { include: { workspace: true } } },
    });
    if (!user) throw new Error('User not found');
    return {
      id: user.id, email: user.email, name: user.name, avatar: user.avatar,
      role: user.role, plan: user.plan,
      vuMinutesUsed: user.vuMinutesUsed, vuMinutesLimit: user.vuMinutesLimit,
      workspaces: user.workspaces.map(w => ({
        id: w.workspace.id, name: w.workspace.name, slug: w.workspace.slug, role: w.role,
      })),
    };
  },

  async generateApiKey(userId: string, name: string, permissions: string[] = ['read', 'execute']) {
    const rawKey = `lp_${nanoid(32)}`;
    const keyHash = await bcrypt.hash(rawKey, 10);
    const apiKey = await prisma.apiKey.create({
      data: { name, keyHash, keyPrefix: rawKey.substring(0, 11), permissions, userId },
    });
    return { id: apiKey.id, name: apiKey.name, key: rawKey, keyPrefix: apiKey.keyPrefix };
  },

  async listApiKeys(userId: string) {
    return prisma.apiKey.findMany({
      where: { userId },
      select: { id: true, name: true, keyPrefix: true, permissions: true, lastUsedAt: true, isActive: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  },

  async revokeApiKey(userId: string, keyId: string) {
    const apiKey = await prisma.apiKey.findFirst({ where: { id: keyId, userId } });
    if (!apiKey) throw new Error('API key not found');
    await prisma.apiKey.update({ where: { id: keyId }, data: { isActive: false } });
    return { success: true };
  },

  async verifyEmail(code: string) {
    const record = await prisma.emailVerificationToken.findUnique({
      where: { token: code },
      include: { user: true },
    });

    if (!record) throw new Error('Invalid verification code');
    if (record.expiresAt < new Date()) {
      await prisma.emailVerificationToken.delete({ where: { id: record.id } });
      throw new Error('Verification code has expired. Please request a new one.');
    }

    await prisma.user.update({
      where: { id: record.userId },
      data: { emailVerified: true },
    });

    await prisma.emailVerificationToken.deleteMany({ where: { userId: record.userId } });

    return { message: 'Email verified successfully' };
  },

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error('User not found');

    const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isValid) throw new Error('Current password is incorrect');

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({ where: { id: userId }, data: { passwordHash } });

    return { message: 'Password changed successfully' };
  },

  async deleteAccount(userId: string, password: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error('User not found');

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) throw new Error('Password is incorrect');

    await prisma.user.delete({ where: { id: userId } });

    return { message: 'Account deleted successfully' };
  },

  async resendVerification(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error('User not found');
    if (user.emailVerified) throw new Error('Email is already verified');

    // Rate limit: check if a token was created in the last 60 seconds
    const recentToken = await prisma.emailVerificationToken.findFirst({
      where: { userId, createdAt: { gt: new Date(Date.now() - 60 * 1000) } },
    });
    if (recentToken) throw new Error('Please wait before requesting another verification email');

    // Delete old tokens and create a new one
    await prisma.emailVerificationToken.deleteMany({ where: { userId } });

    const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
    await prisma.emailVerificationToken.create({
      data: {
        token: verificationCode,
        userId,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
      },
    });

    await emailService.sendVerificationEmail(user.email, user.name, verificationCode);

    return { message: 'Verification email sent' };
  },
};

