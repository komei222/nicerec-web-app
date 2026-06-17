import { getAdminDb } from './firebase-admin';
import { Location } from './types';

const COLLECTION_NAME = 'processedVideos';

export interface ProcessingDebugLog {
  tier1Locations?: number;
  tier2Locations?: number;
  tier3Locations?: number;
  tier2Used?: boolean;
  tier3Used?: boolean;
  tier3SkippedForGapFilling?: boolean;
  isGapFilling?: boolean;
  totalLocations: number;
  ocrTextLength?: number;
  supadataTextLength?: number;
  descriptionLength?: number;
  totalDurationMs?: number;
  timestamp: string;
  autoGapFill?: boolean;
  newLocationsFound?: number;
}

export interface OcrRunDebug {
  runNumber: number;          // 1 = initial OCR, 2 = auto gap-fill, 3+ = manual re-run
  ocrTextLength: number;
  ocrApiDurationMs: number;
  ocrDownloadTimeMs?: number; // Round-trip time from Vercel to Fly.io
  ocrTimedOut: boolean;
  locationsExtracted: number;
  locationsAfterGeocode: number;
  flyChunkDebug?: Record<string, unknown>;
  timestamp: string;
}

export interface ProcessedVideo {
  videoId: string;
  videoTitle: string;
  youtubeUrl: string;
  locations: Location[];
  primaryLocation?: string;
  processedAt: string;
  cost: number;
  processingTime: number;
  locationCount: number;
  coveragePasses: number; // 1 = first pass, 2 = full coverage (max)
  ocrTranscript?: string; // Store OCR text for gap-filling merges
  processCount?: number; // Track how many times this video has been processed/accessed
  debugLogs?: ProcessingDebugLog[]; // Per-run debug info for diagnosing tier performance
  ocrDebugRuns?: OcrRunDebug[]; // Per-OCR-run debug for diagnosing first-vs-second run gap
  processedBy?: string; // Firebase Auth UID of the user who triggered processing
}

export async function getCachedResult(videoId: string): Promise<ProcessedVideo | null> {
  try {
    console.log(`Checking cache for video: ${videoId}`);
    const db = getAdminDb();
    const docRef = db.collection(COLLECTION_NAME).doc(videoId);
    console.log(`DEBUG getCachedResult: path=${docRef.path}`);

    const docSnap = await docRef.get();
    console.log(`DEBUG getCachedResult: exists=${docSnap.exists}`);

    if (docSnap.exists) {
      console.log(`Found cached result for: ${videoId}`);
      const data = docSnap.data() as ProcessedVideo;
      return data;
    }

    console.log(`No cached result found for: ${videoId}`);
    return null;
  } catch (error) {
    console.error('Error checking cache:', error);
    return null;
  }
}

export async function saveResult(result: ProcessedVideo): Promise<void> {
  try {
    console.log(`Saving result for video: ${result.videoId}`);
    const db = getAdminDb();
    const docRef = db.collection(COLLECTION_NAME).doc(result.videoId);
    console.log(`DEBUG saveResult: path=${docRef.path}`);

    // Check if there's an existing cached result to merge with
    const existingSnap = await docRef.get();
    let mergedLocations = result.locations;
    let coveragePasses = result.coveragePasses;
    let processCount = 1;

    // Append new debug log entry
    let debugLogs: ProcessingDebugLog[] = [];
    let ocrDebugRuns: OcrRunDebug[] = [];

    if (existingSnap.exists) {
      const existingData = existingSnap.data() as ProcessedVideo;
      const existingNames = new Set(existingData.locations.map(l => l.name.toLowerCase()));

      // Carry forward existing debug logs and OCR debug runs
      debugLogs = existingData.debugLogs || [];
      ocrDebugRuns = existingData.ocrDebugRuns || [];

      // Add new locations that don't already exist
      const newLocations = result.locations.filter(
        loc => !existingNames.has(loc.name.toLowerCase())
      );

      if (newLocations.length > 0) {
        mergedLocations = [...existingData.locations, ...newLocations];
        console.log(`Merged ${newLocations.length} new locations with ${existingData.locations.length} existing`);
      } else {
        mergedLocations = existingData.locations;
      }

      // Cap coverage passes at 2 (full coverage)
      // Default to 0 if coveragePasses is undefined (old cache entries)
      const existingPasses = existingData.coveragePasses || 0;
      console.log(`DEBUG saveResult: existingPasses=${existingPasses}, result.coveragePasses=${result.coveragePasses}`);
      coveragePasses = Math.min(2, Math.max(existingPasses + 1, result.coveragePasses));
      console.log(`DEBUG saveResult: computed coveragePasses=${coveragePasses}`);

      // Increment process count
      processCount = (existingData.processCount || 0) + 1;
    }

    // Append the current run's debug log
    if (result.debugLogs && result.debugLogs.length > 0) {
      debugLogs = [...debugLogs, ...result.debugLogs];
    }

    // Append the current run's OCR debug
    if (result.ocrDebugRuns && result.ocrDebugRuns.length > 0) {
      ocrDebugRuns = [...ocrDebugRuns, ...result.ocrDebugRuns];
    }

    // Deep-remove undefined values (Firebase Firestore rejects undefined at any nesting level)
    const removeUndefined = (obj: unknown): unknown => {
      if (obj === null || obj === undefined) return null;
      if (Array.isArray(obj)) return obj.map(removeUndefined);
      if (typeof obj === 'object') {
        return Object.fromEntries(
          Object.entries(obj as Record<string, unknown>)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, removeUndefined(v)])
        );
      }
      return obj;
    };

    const cleanedResult = removeUndefined({
      ...result,
      locations: mergedLocations,
      locationCount: mergedLocations.length,
      coveragePasses,
      processCount,
      debugLogs,
      ocrDebugRuns,
    });

    console.log(`DEBUG saveResult: About to save - coveragePasses=${coveragePasses}, processCount=${processCount}, locations=${mergedLocations.length}`);
    await docRef.set(cleanedResult as Record<string, unknown>);

    console.log(`Saved to cache: ${mergedLocations.length} locations, ${coveragePasses} passes, processCount: ${processCount}`);
  } catch (error) {
    console.error('Error saving to cache:', error);
  }
}

// ============================================
// Active Processing (for progressive loading)
// ============================================

const ACTIVE_PROCESSING_COLLECTION = 'activeProcessing';

export interface ActiveProcessing {
  videoId: string;
  videoTitle: string;
  youtubeUrl: string;
  locations: Location[];
  primaryLocation?: string;
  ocrPending: boolean;
  updatedAt: string;
  phase: 'tier1' | 'tier1+3' | 'complete';
}

// Save partial results while OCR is still processing
export async function saveActiveProcessing(data: ActiveProcessing): Promise<void> {
  try {
    console.log(`Saving active processing for: ${data.videoId}, phase: ${data.phase}, locations: ${data.locations.length}`);
    const db = getAdminDb();
    const docRef = db.collection(ACTIVE_PROCESSING_COLLECTION).doc(data.videoId);
    // Deep-remove undefined values (Firebase Firestore rejects them)
    const removeUndefined = (obj: unknown): unknown => {
      if (obj === null || obj === undefined) return null;
      if (Array.isArray(obj)) return obj.map(removeUndefined);
      if (typeof obj === 'object') {
        return Object.fromEntries(
          Object.entries(obj as Record<string, unknown>)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, removeUndefined(v)])
        );
      }
      return obj;
    };
    const cleaned = removeUndefined({
      ...data,
      updatedAt: new Date().toISOString(),
    });
    await docRef.set(cleaned as Record<string, unknown>);
    console.log(`Active processing saved: ${data.locations.length} locations, ocrPending: ${data.ocrPending}`);
  } catch (error) {
    console.error('Error saving active processing:', error);
  }
}

// Get active processing state
export async function getActiveProcessing(videoId: string): Promise<ActiveProcessing | null> {
  try {
    const db = getAdminDb();
    const docRef = db.collection(ACTIVE_PROCESSING_COLLECTION).doc(videoId);
    const docSnap = await docRef.get();

    if (docSnap.exists) {
      return docSnap.data() as ActiveProcessing;
    }
    return null;
  } catch (error) {
    console.error('Error getting active processing:', error);
    return null;
  }
}

// Clean up active processing after completion
export async function deleteActiveProcessing(videoId: string): Promise<void> {
  try {
    const db = getAdminDb();
    await db.collection(ACTIVE_PROCESSING_COLLECTION).doc(videoId).delete();
    console.log(`Cleaned up active processing for: ${videoId}`);
  } catch (error) {
    console.error('Error deleting active processing:', error);
  }
}

// Increment process count when returning cached result (for analytics)
export async function incrementProcessCount(videoId: string): Promise<void> {
  try {
    const db = getAdminDb();
    const docRef = db.collection(COLLECTION_NAME).doc(videoId);
    const docSnap = await docRef.get();

    if (docSnap.exists) {
      const existingData = docSnap.data() as ProcessedVideo;
      const newCount = (existingData.processCount || 0) + 1;

      await docRef.set({
        ...existingData,
        processCount: newCount,
      });

      console.log(`Incremented processCount for ${videoId}: ${newCount}`);
    }
  } catch (error) {
    console.error('Error incrementing process count:', error);
  }
}
