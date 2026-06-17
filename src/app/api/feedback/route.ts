import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';

export async function POST(request: NextRequest) {
  try {
    const { message, email, userId, page } = await request.json();

    if (!message || !message.trim()) {
      return NextResponse.json({ success: false, error: 'Message is required' }, { status: 400 });
    }

    const db = getAdminDb();
    const feedbackId = `feedback_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    await db.collection('feedback').doc(feedbackId).set({
      message: message.trim(),
      email: email?.trim() || null,
      userId: userId || null,
      page: page || 'unknown',
      createdAt: new Date().toISOString(),
      userAgent: request.headers.get('user-agent') || null,
    });

    console.log('Feedback saved:', feedbackId);
    return NextResponse.json({ success: true, id: feedbackId });
  } catch (error) {
    console.error('Error saving feedback:', error);
    return NextResponse.json({ success: false, error: 'Failed to save feedback' }, { status: 500 });
  }
}
