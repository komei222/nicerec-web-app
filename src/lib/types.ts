export interface Location {
  name: string;
  category: string;
  notes?: string;
  area?: string;
  coordinates?: {
    lat: number;
    lng: number;
  };
  address?: string;
  placeId?: string; // Google Places place_id for precise Maps links
  timestamp?: string; // Format: "MM:SS" or "HH:MM:SS"
  timestampSeconds?: number; // Seconds into video
  timestampSource?: 'supadata' | 'ocr'; // Source of timestamp (supadata is more accurate)
  source?: 'description' | 'ocr' | 'captions'; // Which extraction tier found this location
}

export interface TranscriptResult {
  success: boolean;
  transcript?: string;
  videoTitle?: string;
  durationMinutes?: number;
  error?: string;
}

export interface AnalysisResult {
  success: boolean;
  locations?: Location[];
  primaryLocation?: string;
  error?: string;
}

export interface ProcessingResult {
  success: boolean;
  locations?: Location[];
  videoTitle?: string;
  youtubeUrl?: string;
  error?: string;
}

export type ProcessingStep = {
  id: string;
  label: string;
  status: 'pending' | 'loading' | 'complete' | 'error';
};
