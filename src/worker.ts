// K6 Worker - Processes test execution jobs
import { testWorker } from './lib/queue.js';

console.log('🚀 LoadPulse K6 Worker starting...');
console.log('📋 Listening for test execution jobs...');

const shutdown = async () => {
  console.log('⏹️ Shutting down worker...');
  await testWorker.close();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

testWorker.on('ready', () => console.log('✅ Test worker ready'));
testWorker.on('error', (err) => console.error('❌ Test worker error:', err));

