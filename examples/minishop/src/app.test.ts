import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { createClient } from 'redis';
import { afterAll, beforeAll, test, expect } from 'vitest';
import { createApp } from './app.js';
import Product from './models/Product.js';

const redis = createClient({ url: 'redis://127.0.0.1:6379', socket: { reconnectStrategy: false } });
beforeAll(async () => {
  await mongoose.connect('mongodb://127.0.0.1:27017/minishop_test?directConnection=true', {
    serverSelectionTimeoutMS: 3000,
  });
  await redis.connect();
});
afterAll(async () => {
  if (redis.isOpen) await redis.close();
  await mongoose.disconnect();
});

test.each([
  { skip: false, dropRate: 0, delayMs: 0, outcome: 'completed' },
  { skip: true, dropRate: 0, delayMs: 0, outcome: 'skipped' },
  { skip: false, dropRate: 1, delayMs: 0, outcome: 'dropped' },
  { skip: false, dropRate: 0, delayMs: 1000, outcome: 'completed' },
])('invalidation $outcome with $delayMs ms refill delay', async (mode) => {
  const productId = randomUUID();
  const app = createApp(redis, mode);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing port');
    const url = 'http://127.0.0.1:' + address.port + '/products/' + productId;
    await Product.create({ productId, price: 100, name: 'Test', description: 'Test', category: 'Test' });
    const read = async () => (await fetch(url)).json();
    const first = read();
    if (mode.delayMs) {
      // Wait until the GET has captured the original price.
      await once(app, 'refill');
    } else {
      expect(await first).toMatchObject({ source: 'database', product: { price: 100 } });
      expect(await read()).toMatchObject({ source: 'cache', product: { price: 100 } });
    }
    const update = await fetch(url, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ price: 120 }),
    });
    expect(await update.json()).toMatchObject({ invalidation: mode.outcome, product: { price: 120 } });
    await first;
    const stale = mode.delayMs > 0 || mode.outcome !== 'completed';
    expect(await read()).toMatchObject({
      source: stale ? 'cache' : 'database', product: { price: stale ? 100 : 120 },
    });
    expect((await Product.findOne({ productId }))?.price).toBe(120);
  } finally {
    server.close();
    await Product.deleteOne({ productId });
    await redis.del('product:' + productId);
  }
});
