import dotenv from 'dotenv';
dotenv.config();

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isDev: process.env.NODE_ENV !== 'production',
  isProd: process.env.NODE_ENV === 'production',
  port: parseInt(process.env.PORT || process.env.API_PORT || '3001', 10),
  host: process.env.API_HOST || '0.0.0.0',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  databaseUrl: process.env.DATABASE_URL!,
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  jwtSecret: process.env.JWT_SECRET || 'development-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  influxUrl: process.env.INFLUXDB_URL || 'http://localhost:8086',
  influxToken: process.env.INFLUXDB_TOKEN || '',
  influxOrg: process.env.INFLUXDB_ORG || 'loadpulse',
  influxBucket: process.env.INFLUXDB_BUCKET || 'metrics',
  encryptionKey: process.env.ENCRYPTION_KEY || 'default-encryption-key-32chars!',
  influxEnabled: !!(process.env.INFLUXDB_URL && process.env.INFLUXDB_TOKEN),
  resendApiKey: process.env.RESEND_API_KEY || '',
  resendFromEmail: process.env.RESEND_FROM_EMAIL || 'LoadPulse <onboarding@resend.dev>',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  plans: {
    FREE: { vuMinutesLimit: 1000, retentionDays: 7, maxTests: 5 },
    STARTER: { vuMinutesLimit: 10000, retentionDays: 30, maxTests: 25 },
    PRO: { vuMinutesLimit: 50000, retentionDays: 90, maxTests: 100 },
    ENTERPRISE: { vuMinutesLimit: 999999, retentionDays: 365, maxTests: 999999 },
  },
};

