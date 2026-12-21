import express from 'express';
import mongoose from 'mongoose';
import type { createClient } from 'redis';
import Product from './models/Product.js';

export function createApp(
  redis: ReturnType<typeof createClient>,
  chaos = {
    skip: process.env.CHAOS_SKIP_INVALIDATION === 'true',
    dropRate: Number(process.env.CHAOS_DROP_RATE ?? 0),
    delayMs: Number(process.env.CHAOS_REFILL_DELAY_MS ?? 0),
  },
) {
  // Express application
  const app = express();

  app.use(express.json());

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
    } catch {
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

      // Let a concurrent PATCH invalidate the key before this older read fills it.
      if (chaos.delayMs > 0) {
        app.emit('refill', productId);
        await new Promise(resolve => setTimeout(resolve, chaos.delayMs));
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
      const newPrice = req.body?.price;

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
      { returnDocument: 'after', runValidators: true }
      ).lean();

      if (!updatedProduct) {
        return res.status(404).json({
          message: 'Product not found',
        });
      }

      // 2. Chaos switch: optionally skip cache invalidation
      const cacheKey = `product:${productId}`;
      const invalidation = chaos.skip ? 'skipped'
        : chaos.dropRate > 0 && Math.random() < chaos.dropRate ? 'dropped'
        : 'completed';

      if (invalidation !== 'completed') {
        console.log(`CHAOS: Invalidation ${invalidation} for ${cacheKey}`);
      } else {
        await redis.del(cacheKey);
        console.log(`Cache INVALIDATED: ${cacheKey}`);
      }

      // 3. Return the updated product
      return res.status(200).json({
        message: invalidation === 'completed'
          ? 'Product updated and cache invalidated'
          : `Product updated but cache invalidation ${invalidation}`,
        invalidation,
        product: updatedProduct,
      });
    } catch (error) {
      console.error('Error updating product:', error);

      return res.status(500).json({
        message: 'Internal server error',
      });
    }
  });

  return app;
}
