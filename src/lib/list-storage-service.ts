import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  query,
  orderBy,
  where,
  Timestamp
} from 'firebase/firestore';
import { db } from './firebase';
import { Location } from './types';

export interface SavedList {
  id: string;
  youtubeUrl: string;
  videoTitle: string;
  locations: Location[];
  primaryLocation?: string;
  mapUrl?: string;
  createdAt: Date;
  userId: string;
}

export interface SaveListParams {
  youtubeUrl: string;
  videoTitle: string;
  locations: Location[];
  primaryLocation?: string;
  mapUrl?: string;
  userId: string;
}

const COLLECTION_NAME = 'savedLists';
const HISTORY_COLLECTION = 'conversionHistory';

function generateListId(): string {
  return `list_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

function generateHistoryId(): string {
  return `history_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

export interface ConversionHistory {
  id: string;
  youtubeUrl: string;
  videoTitle: string;
  locationCount: number;
  primaryLocation?: string;
  createdAt: Date;
  userId: string;
}

export async function addConversionHistory(params: {
  youtubeUrl: string;
  videoTitle: string;
  locationCount: number;
  primaryLocation?: string;
  userId: string;
}): Promise<string> {
  try {
    // Check if history entry for this video already exists
    const historyCollection = collection(db, HISTORY_COLLECTION);
    const q = query(
      historyCollection,
      where('userId', '==', params.userId),
      where('youtubeUrl', '==', params.youtubeUrl)
    );
    const existingDocs = await getDocs(q);

    let historyId: string;

    if (!existingDocs.empty) {
      // Update existing entry if new one has more locations
      const existingDoc = existingDocs.docs[0];
      const existingData = existingDoc.data();

      if (params.locationCount > (existingData.locationCount || 0)) {
        historyId = existingDoc.id;
        console.log('Updating existing history entry:', historyId);
      } else {
        // Skip if existing has same or more locations
        console.log('History entry already exists with same or more locations, skipping');
        return existingDoc.id;
      }
    } else {
      historyId = generateHistoryId();
      console.log('Creating new history entry:', historyId);
    }

    const historyData = {
      youtubeUrl: params.youtubeUrl,
      videoTitle: params.videoTitle,
      locationCount: params.locationCount,
      primaryLocation: params.primaryLocation || '',
      createdAt: Timestamp.now(),
      userId: params.userId,
    };

    const docRef = doc(db, HISTORY_COLLECTION, historyId);
    await setDoc(docRef, historyData);

    console.log('Conversion history saved:', historyId);
    return historyId;
  } catch (error: unknown) {
    console.error('Error saving conversion history:', error);
    const err = error as { message?: string };
    throw new Error(err.message || 'Failed to save history');
  }
}

export async function getConversionHistory(userId: string): Promise<ConversionHistory[]> {
  try {
    const historyCollection = collection(db, HISTORY_COLLECTION);
    const q = query(
      historyCollection,
      where('userId', '==', userId),
      orderBy('createdAt', 'desc')
    );
    const querySnapshot = await getDocs(q);

    const history: ConversionHistory[] = [];

    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      history.push({
        id: docSnap.id,
        youtubeUrl: data.youtubeUrl,
        videoTitle: data.videoTitle,
        locationCount: data.locationCount,
        primaryLocation: data.primaryLocation,
        createdAt: data.createdAt?.toDate() || new Date(),
        userId: data.userId,
      });
    });

    // Deduplicate by YouTube URL - keep the one with the most locations
    const deduped = deduplicateHistoryByUrl(history);

    console.log(`Retrieved ${history.length} conversion history items, deduplicated to ${deduped.length}`);
    return deduped;
  } catch (error: unknown) {
    console.error('Error retrieving conversion history:', error);
    const err = error as { message?: string };
    throw new Error(err.message || 'Failed to retrieve history');
  }
}

// Deduplicate history by YouTube URL, keeping the one with the most locations
function deduplicateHistoryByUrl(history: ConversionHistory[]): ConversionHistory[] {
  const byUrl = new Map<string, ConversionHistory>();

  for (const item of history) {
    const normalizedUrl = normalizeYoutubeUrl(item.youtubeUrl);
    const existing = byUrl.get(normalizedUrl);

    if (!existing || item.locationCount > existing.locationCount) {
      byUrl.set(normalizedUrl, item);
    }
  }

  // Return sorted by createdAt desc
  return Array.from(byUrl.values()).sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );
}

export async function saveList(params: SaveListParams): Promise<string> {
  try {
    // Check if a list with the same YouTube URL already exists for this user
    const listsCollection = collection(db, COLLECTION_NAME);
    const q = query(
      listsCollection,
      where('userId', '==', params.userId),
      where('youtubeUrl', '==', params.youtubeUrl)
    );
    const existingDocs = await getDocs(q);

    let listId: string;
    let existingCreatedAt: Timestamp | null = null;

    if (!existingDocs.empty) {
      // Update existing list instead of creating duplicate
      listId = existingDocs.docs[0].id;
      existingCreatedAt = existingDocs.docs[0].data().createdAt || null;
      console.log('Updating existing list:', listId);
    } else {
      // Create new list
      listId = generateListId();
      console.log('Creating new list:', listId);
    }

    const listData = {
      youtubeUrl: params.youtubeUrl,
      videoTitle: params.videoTitle,
      locations: params.locations,
      primaryLocation: params.primaryLocation || '',
      mapUrl: params.mapUrl || '',
      createdAt: existingCreatedAt || Timestamp.now(),
      userId: params.userId,
    };

    const docRef = doc(db, COLLECTION_NAME, listId);
    await setDoc(docRef, listData);

    console.log('List saved to Firebase:', listId);
    return listId;
  } catch (error: unknown) {
    console.error('Error saving list to Firebase:', error);
    const err = error as { message?: string };
    throw new Error(err.message || 'Failed to save list');
  }
}

export async function getSavedLists(userId: string): Promise<SavedList[]> {
  try {
    const listsCollection = collection(db, COLLECTION_NAME);
    const q = query(
      listsCollection,
      where('userId', '==', userId),
      orderBy('createdAt', 'desc')
    );
    const querySnapshot = await getDocs(q);

    const lists: SavedList[] = [];

    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      lists.push({
        id: docSnap.id,
        youtubeUrl: data.youtubeUrl,
        videoTitle: data.videoTitle,
        locations: data.locations,
        primaryLocation: data.primaryLocation,
        mapUrl: data.mapUrl,
        createdAt: data.createdAt?.toDate() || new Date(),
        userId: data.userId,
      });
    });

    // Deduplicate by YouTube URL - keep the one with the most locations
    const deduped = deduplicateListsByUrl(lists);

    console.log(`Retrieved ${lists.length} saved lists, deduplicated to ${deduped.length}`);
    return deduped;
  } catch (error: unknown) {
    console.error('Error retrieving lists from Firebase:', error);
    const err = error as { message?: string };
    throw new Error(err.message || 'Failed to retrieve lists');
  }
}

// Deduplicate lists by YouTube URL, keeping the one with the most locations
function deduplicateListsByUrl(lists: SavedList[]): SavedList[] {
  const byUrl = new Map<string, SavedList>();

  for (const list of lists) {
    // Normalize URL to handle variations (with/without www, etc.)
    const normalizedUrl = normalizeYoutubeUrl(list.youtubeUrl);
    const existing = byUrl.get(normalizedUrl);

    if (!existing || list.locations.length > existing.locations.length) {
      byUrl.set(normalizedUrl, list);
    }
  }

  // Return sorted by createdAt desc
  return Array.from(byUrl.values()).sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );
}

// Normalize YouTube URL to handle variations
// Handles: desktop, mobile (m.youtube.com), youtu.be, shorts, embeds
function normalizeYoutubeUrl(url: string): string {
  try {
    // Extract video ID from various YouTube URL formats
    const patterns = [
      // Standard watch URLs (desktop & mobile): youtube.com/watch?v=ID, m.youtube.com/watch?v=ID
      /(?:youtube\.com|m\.youtube\.com)\/watch\?v=([a-zA-Z0-9_-]{11})/,
      // Short URLs: youtu.be/ID
      /youtu\.be\/([a-zA-Z0-9_-]{11})/,
      // Shorts: youtube.com/shorts/ID
      /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
      // Embeds: youtube.com/embed/ID
      /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
      // Old format: youtube.com/v/ID
      /youtube\.com\/v\/([a-zA-Z0-9_-]{11})/,
      // Just the ID (11 chars)
      /^([a-zA-Z0-9_-]{11})$/
    ];

    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) {
        return match[1]; // Return just the video ID
      }
    }
    return url; // Fallback to original URL
  } catch {
    return url;
  }
}

export async function getList(listId: string): Promise<SavedList | null> {
  try {
    const docRef = doc(db, COLLECTION_NAME, listId);
    const docSnap = await getDoc(docRef);

    if (docSnap.exists()) {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        youtubeUrl: data.youtubeUrl,
        videoTitle: data.videoTitle,
        locations: data.locations,
        primaryLocation: data.primaryLocation,
        mapUrl: data.mapUrl,
        createdAt: data.createdAt?.toDate() || new Date(),
        userId: data.userId,
      };
    }

    return null;
  } catch (error: unknown) {
    console.error('Error retrieving list from Firebase:', error);
    const err = error as { message?: string };
    throw new Error(err.message || 'Failed to retrieve list');
  }
}

export async function deleteList(listId: string): Promise<void> {
  try {
    const docRef = doc(db, COLLECTION_NAME, listId);
    await deleteDoc(docRef);
    console.log('List deleted from Firebase:', listId);
  } catch (error: unknown) {
    console.error('Error deleting list from Firebase:', error);
    const err = error as { message?: string };
    throw new Error(err.message || 'Failed to delete list');
  }
}

// Save user feedback to Firestore
const FEEDBACK_COLLECTION = 'feedback';

export async function saveFeedback(params: {
  message: string;
  userId?: string;
  userEmail?: string;
  page?: string;
}): Promise<void> {
  try {
    const feedbackId = `feedback_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const feedbackData = {
      message: params.message,
      userId: params.userId || null,
      userEmail: params.userEmail || null,
      page: params.page || 'unknown',
      createdAt: Timestamp.now(),
      userAgent: typeof window !== 'undefined' ? window.navigator.userAgent : null,
    };

    const docRef = doc(db, FEEDBACK_COLLECTION, feedbackId);
    await setDoc(docRef, feedbackData);
    console.log('Feedback saved:', feedbackId);
  } catch (error: unknown) {
    console.error('Error saving feedback:', error);
    const err = error as { message?: string };
    throw new Error(err.message || 'Failed to save feedback');
  }
}
