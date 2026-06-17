import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { Location } from './types';

export interface ActiveProcessingState {
  videoId: string;
  videoTitle: string;
  youtubeUrl: string;
  locations: Location[];
  primaryLocation?: string;
  ocrPending: boolean;
  phase: 'tier1' | 'tier1+3' | 'complete';
  updatedAt: string;
}

export function useActiveProcessing(videoId: string | null) {
  const [data, setData] = useState<ActiveProcessingState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!videoId) {
      setLoading(false);
      return;
    }

    console.log(`[FIREBASE_SUBSCRIBE] videoId=${videoId}, timestamp=${new Date().toISOString()}`);

    const unsubscribe = onSnapshot(
      doc(db, 'activeProcessing', videoId),
      (snapshot) => {
        if (snapshot.exists()) {
          const newData = snapshot.data() as ActiveProcessingState;
          console.log(`[FIREBASE_UPDATE] videoId=${videoId}, locations=${newData.locations.length}, phase=${newData.phase}, ocrPending=${newData.ocrPending}, updatedAt=${newData.updatedAt}`);
          setData(newData);
        } else {
          console.log(`[FIREBASE_UPDATE] videoId=${videoId}, doc_not_found (may have been cleaned up)`);
          setData(null);
        }
        setLoading(false);
      },
      (err) => {
        console.error(`[FIREBASE_ERROR] videoId=${videoId}, error=${err.message}`);
        setError(err.message);
        setLoading(false);
      }
    );

    return () => {
      console.log(`[FIREBASE_UNSUBSCRIBE] videoId=${videoId}`);
      unsubscribe();
    };
  }, [videoId]);

  return { data, loading, error };
}
