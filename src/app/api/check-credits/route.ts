import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

// Lazy initialization
let db: FirebaseFirestore.Firestore | null = null;

async function getDb(): Promise<FirebaseFirestore.Firestore | null> {
  if (db) return db;

  try {
    const { initializeApp, getApps, cert } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');

    if (!getApps().length) {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
      if (!serviceAccount.project_id) {
        console.error('Invalid service account');
        return null;
      }
      initializeApp({
        credential: cert(serviceAccount),
      });
    }

    db = getFirestore();
    return db;
  } catch (error) {
    console.error('Failed to initialize Firebase Admin:', error);
    return null;
  }
}

function hashIP(ip: string): string {
  return crypto.createHash('sha256').update(ip).digest('hex').substring(0, 16);
}

function getClientIP(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'unknown';
  return ip;
}

// GET: Check how many credits this IP or user has
export async function GET(request: NextRequest) {
  try {
    const database = await getDb();
    if (!database) {
      // Fail open if DB not available
      return NextResponse.json({ credits: 1, used: 0, requiresAccount: false });
    }

    // Check if userId is provided (logged-in user)
    const userId = request.nextUrl.searchParams.get('userId');

    if (userId) {
      // Check user's subscription/credits from users collection
      const userDoc = await database.collection('users').doc(userId).get();

      if (userDoc.exists) {
        const userData = userDoc.data();
        const userCredits = userData?.credits;

        // -1 means unlimited subscription
        if (userCredits === -1) {
          return NextResponse.json({ credits: -1, used: 0, requiresAccount: false, unlimited: true });
        }

        // User has specific credit count
        if (typeof userCredits === 'number' && userCredits > 0) {
          return NextResponse.json({ credits: userCredits, used: 0, requiresAccount: false });
        }
      }

      // User exists but has no credits - fall through to IP check or return 0
      return NextResponse.json({ credits: 0, used: 0, requiresAccount: true });
    }

    // No userId - check if this IP already used their free credit
    const ip = getClientIP(request);
    const hashedIP = hashIP(ip);
    const ipRef = database.collection('ipCredits').doc(hashedIP);
    const ipDoc = await ipRef.get();

    if (ipDoc.exists) {
      const data = ipDoc.data();
      const used = data?.used || 0;
      if (used >= 1) {
        // This IP already used their free credit
        return NextResponse.json({ credits: 0, used, requiresAccount: true });
      }
    }

    // IP hasn't used their free credit yet
    return NextResponse.json({ credits: 1, used: 0, requiresAccount: false });
  } catch (error) {
    console.error('Error checking credits:', error);
    // On error, allow usage (fail open)
    return NextResponse.json({ credits: 1, used: 0, requiresAccount: false });
  }
}

// POST: Record that this IP used a credit
export async function POST(request: NextRequest) {
  try {
    const database = await getDb();
    if (!database) {
      return NextResponse.json({ success: false });
    }

    const ip = getClientIP(request);
    const hashedIP = hashIP(ip);

    const ipRef = database.collection('ipCredits').doc(hashedIP);
    const ipDoc = await ipRef.get();

    if (!ipDoc.exists) {
      // First use - create record
      await ipRef.set({
        used: 1,
        firstUsed: new Date().toISOString(),
        lastUsed: new Date().toISOString()
      });
    } else {
      // Increment usage
      const data = ipDoc.data();
      await ipRef.update({
        used: (data?.used || 0) + 1,
        lastUsed: new Date().toISOString()
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error recording usage:', error);
    return NextResponse.json({ success: false });
  }
}
