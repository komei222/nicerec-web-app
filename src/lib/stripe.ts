import Stripe from 'stripe';

// Server-side Stripe instance (lazy initialization)
let stripeInstance: Stripe | null = null;

export function getStripe(): Stripe {
  if (!stripeInstance) {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY is not set');
    }
    stripeInstance = new Stripe(process.env.STRIPE_SECRET_KEY);
  }
  return stripeInstance;
}

// For backwards compatibility
export const stripe = {
  get checkout() { return getStripe().checkout; },
  get webhooks() { return getStripe().webhooks; },
};

// Product configuration
export const PRODUCTS = {
  // Credit pack (one-time purchase)
  credits_5: {
    name: '5 Credits',
    credits: 5,
    price: 199, // $1.99 in cents
    priceId: process.env.STRIPE_PRICE_5_CREDITS,
  },
  // Unlimited subscription
  unlimited: {
    name: 'Unlimited Monthly',
    credits: -1, // -1 means unlimited
    price: 499, // $4.99/month in cents
    priceId: process.env.STRIPE_PRICE_UNLIMITED,
  },
};

export type ProductKey = keyof typeof PRODUCTS;
