import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';

export async function POST(request: NextRequest) {
  try {
    const { email, platform } = await request.json();

    if (!email || !platform) {
      return NextResponse.json(
        { error: 'Email and platform are required' },
        { status: 400 }
      );
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: 'Invalid email format' },
        { status: 400 }
      );
    }

    // Validate platform
    if (!['ios', 'android'].includes(platform)) {
      return NextResponse.json(
        { error: 'Platform must be ios or android' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const waitlistRef = db.collection('waitlist');

    // Check if email already exists
    const existingDoc = await waitlistRef.where('email', '==', email).get();

    if (!existingDoc.empty) {
      // Update existing entry with new platform preference
      const docId = existingDoc.docs[0].id;
      await waitlistRef.doc(docId).update({
        platform,
        updatedAt: new Date().toISOString(),
      });

      return NextResponse.json({
        success: true,
        message: 'Waitlist preferences updated',
      });
    }

    // Create new waitlist entry
    await waitlistRef.add({
      email,
      platform,
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({
      success: true,
      message: 'Added to waitlist',
    });
  } catch (error) {
    console.error('Waitlist error:', error);
    return NextResponse.json(
      { error: 'Failed to join waitlist' },
      { status: 500 }
    );
  }
}
