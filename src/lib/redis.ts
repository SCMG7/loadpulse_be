import Redis from 'ioredis';
import { config } from '../config/index.js';

const RedisConstructor = Redis as unknown as typeof Redis.default;

export const redis = new RedisConstructor(config.redisUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

redis.on('connect', () => console.log('✅ Connected to Redis'));
redis.on('error', (err: Error) => console.error('❌ Redis error:', err));

