import { describe, it, expect } from 'vitest';
import { Schema, model } from 'mongoose';
import { versionPlugin } from '../src/index.js';

describe('versionPlugin', () => {
  const productSchema = new Schema({
    name: String,
    price: Number
  });

  productSchema.plugin(versionPlugin);

  const Product = model('VersionTestProduct', productSchema);

  it('should initialize _cv to 1 for a new document', () => {
    const product = new Product({
      name: 'Keyboard',
      price: 1000
    });

    expect(product.get('_cv')).toBe(1);
  });
});