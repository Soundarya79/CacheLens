import 'dotenv/config';

import { createApp } from './app.js';
import mongoose from 'mongoose';
import { createClient } from 'redis';

const PORT = Number(process.env.PORT ?? 3001);

const MONGODB_URI =
  process.env.MONGODB_URI ??
  'mongodb://localhost:27017/minishop?replicaSet=rs0';

const REDIS_URL =
  process.env.REDIS_URL ?? 'redis://localhost:6379';

// Redis client
const redis = createClient({
  url: REDIS_URL,
});

// Handle Redis errors
redis.on('error', (error) => {
  console.error('Redis error:', error);
});

// Start application
async function startServer() {
  try {
    console.log('Starting MiniShop...');

    // Connect MongoDB
    await mongoose.connect(MONGODB_URI);

    console.log('MongoDB connected successfully');

    // Connect Redis
    await redis.connect();

    console.log('Redis connected successfully');
    console.log('Redis PING:', await redis.ping());

    // Start Express
    createApp(redis).listen(PORT, () => {
      console.log(`MiniShop running at http://localhost:${PORT}`);
    });

  } catch (error) {
    console.error('Failed to start MiniShop:', error);

    if (redis.isOpen) {
      await redis.close().catch(() => {});
    }

    await mongoose.disconnect().catch(() => {});

    process.exitCode = 1;
  }
}

void startServer();