import { doc, getDoc, setDoc, updateDoc, Timestamp } from 'firebase/firestore';
import { db } from './firebase';

const USERS_COLLECTION = 'users';
const FREE_CREDITS = 1;

export interface UserCredits {
  credits: number; // -1 means unlimited
  subscriptionId?: string;
  subscriptionStatus?: string;
}

export async function getUserCredits(userId: string, userEmail?: string): Promise<UserCredits> {
  try {
    const userRef = doc(db, USERS_COLLECTION, userId);
    const userDoc = await getDoc(userRef);

    if (userDoc.exists()) {
      const data = userDoc.data();
      return {
        credits: data.credits ?? FREE_CREDITS,
        subscriptionId: data.subscriptionId,
        subscriptionStatus: data.subscriptionStatus,
      };
    }

    // Check if there's a document by email (for manually added unlimited users)
    if (userEmail) {
      const emailRef = doc(db, USERS_COLLECTION, userEmail);
      const emailDoc = await getDoc(emailRef);
      if (emailDoc.exists()) {
        const data = emailDoc.data();
        // If found by email, migrate to UID-based document
        await setDoc(userRef, {
          credits: data.credits ?? FREE_CREDITS,
          email: userEmail,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
        return {
          credits: data.credits ?? FREE_CREDITS,
          subscriptionId: data.subscriptionId,
          subscriptionStatus: data.subscriptionStatus,
        };
      }
    }

    // Create new user with free credits
    await setDoc(userRef, {
      credits: FREE_CREDITS,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    return { credits: FREE_CREDITS };
  } catch (error) {
    console.error('Error getting user credits:', error);
    return { credits: FREE_CREDITS };
  }
}

export async function deductCredit(userId: string): Promise<boolean> {
  try {
    const userRef = doc(db, USERS_COLLECTION, userId);
    const userDoc = await getDoc(userRef);

    if (!userDoc.exists()) {
      return false;
    }

    const data = userDoc.data();
    const currentCredits = data.credits ?? 0;

    // -1 means unlimited subscription
    if (currentCredits === -1) {
      return true;
    }

    if (currentCredits <= 0) {
      return false;
    }

    await updateDoc(userRef, {
      credits: currentCredits - 1,
      updatedAt: Timestamp.now(),
    });

    return true;
  } catch (error) {
    console.error('Error deducting credit:', error);
    return false;
  }
}

export async function hasCredits(userId: string): Promise<boolean> {
  const { credits } = await getUserCredits(userId);
  return credits === -1 || credits > 0; // -1 = unlimited
}

export function isUnlimited(credits: number): boolean {
  return credits === -1;
}
