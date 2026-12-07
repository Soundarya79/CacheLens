
import 'dotenv/config';

import mongoose from 'mongoose';
import Product from './models/Product.js';

const MONGODB_URI =
  process.env.MONGODB_URI ??
  'mongodb://localhost:27017/minishop?replicaSet=rs0';

const sampleProducts = [
  {
    productId: '101',
    name: 'Wireless Headphones',
    description: 'Premium wireless headphones',
    price: 1000,
    category: 'Electronics',
  },
  {
    productId: '102',
    name: 'Mechanical Keyboard',
    description: 'Mechanical keyboard with RGB lighting',
    price: 2500,
    category: 'Electronics',
  },
  {
    productId: '103',
    name: 'Smart Watch',
    description: 'Fitness tracking smart watch',
    price: 3500,
    category: 'Wearables',
  },
];

async function seedProducts() {
  try {
    await mongoose.connect(MONGODB_URI);

    console.log('Connected to MongoDB');

    for (const product of sampleProducts) {
      await Product.updateOne(
        { productId: product.productId },
        { $set: product },
        { upsert: true }
      );

      console.log(`Seeded product: ${product.productId}`);
    }

    console.log('Product seeding completed!');
  } catch (error) {
    console.error('Seeding failed:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

void seedProducts();
