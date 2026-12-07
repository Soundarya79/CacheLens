
import 'dotenv/config';

import express from 'express';
import mongoose from 'mongoose';
import { createClient } from 'redis';
import Product from './models/Product.js';

const PORT = Number(process.env.PORT ?? 3001);

const MONGODB_URI =
  process.env.MONGODB_URI ??
  'mongodb://localhost:27017/minishop?replicaSet=rs0';

const REDIS_URL =
  process.env.REDIS_URL ?? 'redis://localhost:6379';

// Express application
const app = express();

app.use(express.json());

// Redis client
const redis = createClient({
  url: REDIS_URL,
});

// Handle Redis errors
redis.on('error', (error) => {
  console.error('Redis error:', error);
});

// Health endpoint
app.get('/health', async (_req, res) => {
  try {
    const redisStatus = await redis.ping();

    res.status(200).json({
      status: 'healthy',
      mongodb: mongoose.connection.readyState === 1
        ? 'connected'
        : 'disconnected',
      redis: redisStatus === 'PONG'
        ? 'connected'
        : 'disconnected',
    });
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      message: 'A database connection failed',
    });
  }
});

// Get product by ID (Redis cache-aside)
app.get('/products/:id', async (req, res) => {
  try {
    const productId = req.params.id;
    const cacheKey = `product:${productId}`;

    // 1. Check Redis first
    const cachedProduct = await redis.get(cacheKey);

    if (cachedProduct) {
      console.log(`Cache HIT: ${cacheKey}`);

      return res.status(200).json({
        source: 'cache',
        product: JSON.parse(cachedProduct),
      });
    }

    console.log(`Cache MISS: ${cacheKey}`);

    // 2. If not cached, fetch from MongoDB
    const product = await Product.findOne({ productId }).lean();

    if (!product) {
      return res.status(404).json({
        message: 'Product not found',
      });
    }

    // 3. Store product in Redis for 60 seconds
    await redis.set(cacheKey, JSON.stringify(product), {
      EX: 60,
    });

    console.log(`Cache SET: ${cacheKey}`);

    // 4. Return product
    return res.status(200).json({
      source: 'database',
      product,
    });
  } catch (error) {
    console.error('Error fetching product:', error);

    return res.status(500).json({
      message: 'Internal server error',
    });
  }
});

app.patch('/products/:id', async (req, res) => {
  try {
    const productId = req.params.id;
    const newPrice = req.body.price;

    // Validate the new price
    if (
      typeof newPrice !== 'number' ||
      !Number.isFinite(newPrice) ||
      newPrice < 0
    ) {
      return res.status(400).json({
        message: 'A valid non-negative price is required',
      });
    }

    // 1. Update the product in MongoDB
    const updatedProduct = await Product.findOneAndUpdate(
      { productId },
      { $set: { price: newPrice } },
      { new: true, runValidators: true }
    ).lean();

    if (!updatedProduct) {
      return res.status(404).json({
        message: 'Product not found',
      });
    }

    // 2. Delete the old cached product from Redis
    const cacheKey = `product:${productId}`;
    await redis.del(cacheKey);

    console.log(`Cache INVALIDATED: ${cacheKey}`);

    // 3. Return the updated product
    return res.status(200).json({
      message: 'Product updated and cache invalidated',
      product: updatedProduct,
    });
  } catch (error) {
    console.error('Error updating product:', error);

    return res.status(500).json({
      message: 'Internal server error',
    });
  }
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
    app.listen(PORT, () => {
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