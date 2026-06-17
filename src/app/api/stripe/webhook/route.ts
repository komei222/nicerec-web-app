import { NextRequest, NextResponse } from 'next/server';
import { getStripe } from '@/lib/stripe';
import { doc, setDoc, getDoc, updateDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import Stripe from 'stripe';

const USERS_COLLECTION = 'users';

async function addCreditsToUser(userId: string, credits: number) {
  const userRef = doc(db, USERS_COLLECTION, userId);
  const userDoc = await getDoc(userRef);

  if (userDoc.exists()) {
    const currentCredits = userDoc.data().credits || 0;
    await updateDoc(userRef, {
      credits: credits === -1 ? -1 : currentCredits + credits, // -1 = unlimited
      updatedAt: Timestamp.now(),
    });
  } else {
    await setDoc(userRef, {
      credits: credits,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
  }
}

async function setSubscriptionStatus(userId: string, subscriptionId: string, status: string) {
  const userRef = doc(db, USERS_COLLECTION, userId);
  await updateDoc(userRef, {
    subscriptionId,
    subscriptionStatus: status,
    updatedAt: Timestamp.now(),
  });
}

export async function POST(request: NextRequest) {
  const body = await request.text();
  const signature = request.headers.get('stripe-signature');

  if (!signature) {
    return NextResponse.json({ error: 'No signature' }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    const stripe = getStripe();
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const { userId, credits } = session.metadata || {};

        if (userId && credits) {
          await addCreditsToUser(userId, parseInt(credits));
          console.log(`Added ${credits} credits to user ${userId}`);
        }
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        const userId = subscription.metadata?.userId;

        if (userId) {
          await setSubscriptionStatus(userId, subscription.id, subscription.status);
          if (subscription.status === 'active') {
            await addCreditsToUser(userId, -1); // -1 = unlimited
          }
          console.log(`Subscription ${subscription.status} for user ${userId}`);
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        const userId = subscription.metadata?.userId;

        if (userId) {
          await setSubscriptionStatus(userId, subscription.id, 'canceled');
          // Reset to 0 credits when subscription ends
          const userRef = doc(db, USERS_COLLECTION, userId);
          await updateDoc(userRef, {
            credits: 0,
            updatedAt: Timestamp.now(),
          });
          console.log(`Subscription canceled for user ${userId}`);
        }
        break;
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Webhook handler error:', error);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
