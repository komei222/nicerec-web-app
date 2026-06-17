import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';

const CREDITS_PER_CODE = 2;

// GET: Validate if a code exists (no userId required)
export async function GET(request: NextRequest) {
  try {
    const code = request.nextUrl.searchParams.get('code');

    if (!code) {
      return NextResponse.json(
        { error: 'Code is required', valid: false },
        { status: 400 }
      );
    }

    const normalizedCode = code.trim().toUpperCase();
    const db = getAdminDb();

    const codesRef = db.collection('referralCodes');
    const codeQuery = await codesRef.where('code', '==', normalizedCode).get();

    if (codeQuery.empty) {
      return NextResponse.json({ valid: false, error: 'Invalid code' }, { status: 400 });
    }

    const codeData = codeQuery.docs[0].data();

    if (!codeData.active) {
      return NextResponse.json({ valid: false, error: 'This code is no longer active' }, { status: 400 });
    }

    return NextResponse.json({ valid: true, credits: CREDITS_PER_CODE });
  } catch (error) {
    console.error('Validate code error:', error);
    return NextResponse.json(
      { valid: false, error: 'Failed to validate code' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { code, userId } = await request.json();

    if (!code || !userId) {
      return NextResponse.json(
        { error: 'Code and userId are required' },
        { status: 400 }
      );
    }

    const normalizedCode = code.trim().toUpperCase();
    const db = getAdminDb();

    // Check if code exists and is active
    const codesRef = db.collection('referralCodes');
    const codeQuery = await codesRef.where('code', '==', normalizedCode).get();

    if (codeQuery.empty) {
      return NextResponse.json(
        { error: 'Invalid code' },
        { status: 400 }
      );
    }

    const codeDoc = codeQuery.docs[0];
    const codeData = codeDoc.data();

    if (!codeData.active) {
      return NextResponse.json(
        { error: 'This code is no longer active' },
        { status: 400 }
      );
    }

    // Check if user has already redeemed any code
    const redemptionsRef = db.collection('codeRedemptions');
    const existingRedemption = await redemptionsRef
      .where('userId', '==', userId)
      .get();

    if (!existingRedemption.empty) {
      return NextResponse.json(
        { error: 'You have already redeemed a code' },
        { status: 400 }
      );
    }

    // Add credits to user
    const userRef = db.collection('users').doc(userId);
    const userDoc = await userRef.get();

    if (userDoc.exists) {
      const currentCredits = userDoc.data()?.credits || 0;
      await userRef.update({
        credits: currentCredits + CREDITS_PER_CODE,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      await userRef.set({
        credits: CREDITS_PER_CODE,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // Record the redemption
    await redemptionsRef.add({
      code: normalizedCode,
      userId,
      creatorName: codeData.creatorName || null,
      redeemedAt: FieldValue.serverTimestamp(),
    });

    // Increment times redeemed on the code
    await codeDoc.ref.update({
      timesRedeemed: FieldValue.increment(1),
    });

    return NextResponse.json({
      success: true,
      message: `You received ${CREDITS_PER_CODE} free credits!`,
      credits: CREDITS_PER_CODE,
    });
  } catch (error) {
    console.error('Redeem code error:', error);
    return NextResponse.json(
      { error: 'Failed to redeem code' },
      { status: 500 }
    );
  }
}
