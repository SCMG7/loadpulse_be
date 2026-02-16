import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import bcrypt from 'bcryptjs';
import { config } from './config/index.js';
import { prisma } from './lib/prisma.js';
import { redis } from './lib/redis.js';
import { authRoutes } from './routes/auth.routes.js';
import { testRoutes } from './routes/test.routes.js';
import { testRunRoutes } from './routes/test-run.routes.js';
import { workspaceRoutes } from './routes/workspace.routes.js';
import { metricsRoutes } from './routes/metrics.routes.js';
import { userRoutes } from './routes/user.routes.js';

const app = Fastify({
  logger: {
    level: config.isDev ? 'debug' : 'info',
    transport: config.isDev
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
  },
});

// Register plugins
async function registerPlugins() {
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: config.corsOrigin, credentials: true });
  await app.register(rateLimit, { max: 100, timeWindow: '1 minute', redis });
  await app.register(jwt, { secret: config.jwtSecret, sign: { expiresIn: config.jwtExpiresIn } });

  await app.register(swagger, {
    openapi: {
      openapi: '3.0.0',
      info: { 
        title: 'LoadPulse API', 
        version: '1.0.0',
        description: 'Enterprise API Load Testing Platform. Authenticate using JWT token or API key.',
      },
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'JWT token from login' },
          apiKey: { type: 'http', scheme: 'bearer', description: 'API key (starts with lp_)' },
        },
      },
      security: [{ bearerAuth: [] }, { apiKey: [] }],
    },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });
}

// Register routes
async function registerRoutes() {
  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));
  
  await app.register(authRoutes, { prefix: '/api/v1/auth' });
  await app.register(userRoutes, { prefix: '/api/v1/users' });
  await app.register(workspaceRoutes, { prefix: '/api/v1/workspaces' });
  await app.register(testRoutes, { prefix: '/api/v1/tests' });
  await app.register(testRunRoutes, { prefix: '/api/v1/runs' });
  await app.register(metricsRoutes, { prefix: '/api/v1/metrics' });
}

// Auth decorator - supports both JWT and API key authentication
app.decorate('authenticate', async function (request: any, reply: any) {
  const authHeader = request.headers.authorization;
  
  if (!authHeader) {
    return reply.status(401).send({ error: 'Unauthorized - No authorization header' });
  }

  // Check for API key (starts with "lp_")
  if (authHeader.startsWith('Bearer lp_')) {
    const apiKey = authHeader.replace('Bearer ', '');
    
    // Find all active API keys and check if any matches
    const apiKeys = await prisma.apiKey.findMany({
      where: { isActive: true },
      include: { user: { select: { id: true, email: true, role: true } } },
    });

    for (const key of apiKeys) {
      const isValid = await bcrypt.compare(apiKey, key.keyHash);
      if (isValid) {
        // Update last used timestamp
        await prisma.apiKey.update({
          where: { id: key.id },
          data: { lastUsedAt: new Date() },
        });
        
        request.user = {
          userId: key.user.id,
          email: key.user.email,
          role: key.user.role,
          apiKeyId: key.id,
        };
        return;
      }
    }
    
    return reply.status(401).send({ error: 'Invalid API key' });
  }

  // Otherwise, try JWT verification
  try {
    await request.jwtVerify();
  } catch (err) {
    reply.status(401).send({ error: 'Unauthorized - Invalid token' });
  }
});

// Graceful shutdown
const gracefulShutdown = async () => {
  app.log.info('Shutting down...');
  await app.close();
  await prisma.$disconnect();
  await redis.quit();
  process.exit(0);
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

// Start server
async function start() {
  try {
    await registerPlugins();
    await registerRoutes();
    await prisma.$connect();
    app.log.info('✅ Connected to PostgreSQL');

    await app.listen({ port: config.port, host: config.host });
    app.log.info(`🚀 LoadPulse API running at http://${config.host}:${config.port}`);
    app.log.info(`📚 API Documentation at http://${config.host}:${config.port}/docs`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
export { app };

