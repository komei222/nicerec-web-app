import axios from 'axios';
import { TranscriptResult } from './types';

const API_BASE_URL = 'https://nicerec-api.vercel.app/api';
const FLY_API_URL = 'https://nicerec-api.fly.dev/api';

export function extractVideoId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\n?#]+)/,
    /youtube\.com\/embed\/([^&\n?#]+)/,
    /youtube\.com\/v\/([^&\n?#]+)/,
    /youtube\.com\/shorts\/([^&\n?#]+)/,  // YouTube Shorts
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) {
      return match[1];
    }
  }

  return null;
}

export async function getVideoInfo(youtubeUrl: string): Promise<TranscriptResult> {
  try {
    const videoId = extractVideoId(youtubeUrl);

    if (!videoId) {
      return {
        success: false,
        error: 'Invalid YouTube URL',
      };
    }

    console.log(`Fetching video info for: ${videoId}`);

    const response = await axios.get(`${API_BASE_URL}/video-info`, {
      params: { url: youtubeUrl },
      timeout: 15000,
    });

    if (response.data.success) {
      console.log(`Video info received (${response.data.description.length} characters)`);
      return {
        success: true,
        transcript: response.data.description,
        videoTitle: response.data.title || 'YouTube Video',
        durationMinutes: response.data.durationMinutes,
      };
    } else {
      console.error('API returned error:', response.data.error);
      return {
        success: false,
        error: response.data.error || 'Failed to fetch video info',
      };
    }
  } catch (error: unknown) {
    console.error('Error fetching video info:', error);
    const axiosError = error as { response?: { data?: { error?: string } }; code?: string; message?: string };

    if (axiosError.response?.data?.error) {
      return {
        success: false,
        error: axiosError.response.data.error,
      };
    }

    if (axiosError.code === 'ECONNABORTED') {
      return {
        success: false,
        error: 'Request timed out. Please try again.',
      };
    }

    return {
      success: false,
      error: axiosError.message || 'Failed to fetch video info',
    };
  }
}

export interface OcrTextWithTimestamp {
  text: string;
  timestamp: number | null;
  timestampFormatted: string | null;
  timestampSeconds: number | null;
  frequency: number;
  source: 'ocr';
}

export interface OcrChunkDebug {
  processingTimeSeconds?: number;
  totalTimeSeconds?: number;
  chunksProcessed?: number;
  successfulChunks?: number;
  timedOutChunks?: number;
  chunkResults?: Array<{
    chunk: number;
    time: string;
    success: boolean;
    timedOut: boolean;
  }>;
}

export async function getGeminiOCR(youtubeUrl: string, retryCount = 0, durationSeconds?: number): Promise<TranscriptResult & { textWithTimestamps?: OcrTextWithTimestamp[]; ocrDebug?: OcrChunkDebug; downloadTimeMs?: number }> {
  const MAX_RETRIES = 0;

  try {
    const videoId = extractVideoId(youtubeUrl);

    if (!videoId) {
      return {
        success: false,
        error: 'Invalid YouTube URL',
      };
    }

    console.log(`Starting Gemini OCR for: ${videoId}${retryCount > 0 ? ` (retry ${retryCount})` : ''}`);

    const downloadStart = Date.now();
    const params: Record<string, string | number> = {
      url: youtubeUrl,
      chunks: 1,  // v2: single-call mode (adaptive FPS + LOW res + no thinking)
    };
    if (durationSeconds) {
      params.duration = durationSeconds;  // Hint for adaptive FPS (>30min = lower FPS)
    }
    const response = await axios.get(`${FLY_API_URL}/gemini-parallel-ocr`, {
      params,
      timeout: 150000,  // 2.5min timeout (120s Fly timeout + network overhead)
    });
    const downloadTimeMs = Date.now() - downloadStart;

    if (response.data.success) {
      const transcriptLength = response.data.transcript?.length || 0;
      const textWithTimestamps = response.data.textWithTimestamps as OcrTextWithTimestamp[] | undefined;
      const flyProcessingTime = response.data.debug?.processingTimeSeconds;
      const flyTotalTime = response.data.debug?.totalTimeSeconds;
      console.log(`Gemini OCR complete (${transcriptLength} chars, ${textWithTimestamps?.length || 0} segments) | Download: ${(downloadTimeMs / 1000).toFixed(1)}s | Fly processing: ${flyProcessingTime?.toFixed(1) || '?'}s | Fly total: ${flyTotalTime?.toFixed(1) || '?'}s`);

      // Retry if OCR returned empty content (likely cold start issue)
      if (transcriptLength === 0 && retryCount < MAX_RETRIES) {
        console.log('OCR returned empty, retrying after delay...');
        await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds
        return getGeminiOCR(youtubeUrl, retryCount + 1, durationSeconds);
      }

      return {
        success: true,
        transcript: response.data.transcript,
        videoTitle: response.data.videoTitle || 'YouTube Video',
        textWithTimestamps,
        ocrDebug: response.data.debug as OcrChunkDebug | undefined,
        downloadTimeMs,
      };
    } else {
      console.error('Gemini OCR returned error:', response.data.error);
      return {
        success: false,
        error: response.data.error || 'Failed to extract text from video',
        downloadTimeMs,
      };
    }
  } catch (error: unknown) {
    console.error('Error with Gemini OCR:', error);
    const axiosError = error as { response?: { status?: number }; code?: string; message?: string };

    if (axiosError.response?.status === 429) {
      return {
        success: false,
        error: 'Rate limit exceeded. Please try again in a minute.',
      };
    }

    if (axiosError.code === 'ECONNABORTED') {
      return {
        success: false,
        error: 'OCR processing timed out. The video may be too long.',
      };
    }

    return {
      success: false,
      error: axiosError.message || 'Failed to extract text from video',
    };
  }
}

export async function getSupadataTranscript(youtubeUrl: string): Promise<TranscriptResult> {
  try {
    const videoId = extractVideoId(youtubeUrl);

    if (!videoId) {
      return {
        success: false,
        error: 'Invalid YouTube URL',
      };
    }

    console.log(`Fetching Supadata transcript for: ${videoId}`);

    // Supadata can take up to 90s on first request (30s initial + 60s polling if async job)
    // Use 120s timeout to ensure we don't cut off a valid response
    const response = await axios.get(`${API_BASE_URL}/supadata-transcript`, {
      params: { url: youtubeUrl },
      timeout: 120000,
    });

    if (response.data.success) {
      console.log(`Supadata transcript received (${response.data.transcript.length} characters)`);
      return {
        success: true,
        transcript: response.data.transcript,
        videoTitle: response.data.videoTitle || 'YouTube Video',
      };
    } else {
      console.error('Supadata API returned error:', response.data.error);
      return {
        success: false,
        error: response.data.error || 'Failed to fetch transcript',
      };
    }
  } catch (error: unknown) {
    console.error('Error fetching Supadata transcript:', error);
    const axiosError = error as { message?: string };
    return {
      success: false,
      error: axiosError.message || 'Failed to fetch transcript',
    };
  }
}
