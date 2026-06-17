import { NextRequest, NextResponse } from 'next/server';
import { PRODUCTS, ProductKey } from '@/lib/stripe';

export async function POST(request: NextRequest) {
  try {
    const { productKey, userId, email } = await request.json();

    if (!productKey || !PRODUCTS[productKey as ProductKey]) {
      return NextResponse.json({ error: 'Invalid product' }, { status: 400 });
    }

    if (!userId) {
      return NextResponse.json({ error: 'User ID required' }, { status: 400 });
    }

    const product = PRODUCTS[productKey as ProductKey];
    const isSubscription = productKey === 'unlimited';

    // Create checkout session via raw fetch (SDK has connection issues on Vercel)
    const successUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'https://nicerec.app'}/pricing?success=true&credits=${product.credits}`;
    const cancelUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'https://nicerec.app'}/pricing?canceled=true`;

    const params = new URLSearchParams();
    params.append('line_items[0][price_data][currency]', 'usd');
    params.append('line_items[0][price_data][product_data][name]', product.name);
    params.append('line_items[0][price_data][product_data][description]',
      isSubscription ? 'Unlimited extractions per month' : `${product.credits} location extractions`);
    params.append('line_items[0][price_data][unit_amount]', product.price.toString());
    if (isSubscription) {
      params.append('line_items[0][price_data][recurring][interval]', 'month');
    }
    params.append('line_items[0][quantity]', '1');
    params.append('mode', isSubscription ? 'subscription' : 'payment');
    params.append('success_url', successUrl);
    params.append('cancel_url', cancelUrl);
    params.append('customer_email', email);
    params.append('metadata[userId]', userId);
    params.append('metadata[productKey]', productKey);
    params.append('metadata[credits]', product.credits.toString());

    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    const session = await res.json();

    if (!res.ok) {
      console.error('Stripe API error:', session);
      return NextResponse.json({ error: session.error?.message || 'Stripe error' }, { status: res.status });
    }

    return NextResponse.json({ url: session.url });
  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const errType = error?.constructor?.name || 'Unknown';
    const stripeCode = (error as Record<string, unknown>)?.code || (error as Record<string, unknown>)?.type || 'none';
    console.error('Stripe checkout error:', errMsg, error);
    return NextResponse.json(
      { error: 'Failed to create checkout session', detail: errMsg, type: errType, code: stripeCode },
      { status: 500 }
    );
  }
}
