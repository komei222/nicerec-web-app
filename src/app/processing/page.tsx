'use client';

import { useEffect, useState, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ProcessingStep, Location } from '@/lib/types';
import { useAuth } from '@/lib/auth-context';

// Convert to title case (e.g., "PARIS" -> "Paris", "new york" -> "New York")
function toTitleCase(str: string): string {
  return str.toLowerCase().replace(/\b\w/g, char => char.toUpperCase());
}

// Known cities/countries for validation
const knownLocations = [
  'tokyo', 'kyoto', 'osaka', 'japan', 'paris', 'london', 'rome', 'italy', 'france',
  'spain', 'barcelona', 'madrid', 'germany', 'berlin', 'amsterdam', 'netherlands',
  'new york', 'los angeles', 'chicago', 'san francisco', 'miami', 'las vegas',
  'bangkok', 'singapore', 'hong kong', 'seoul', 'korea', 'taiwan', 'taipei',
  'bali', 'indonesia', 'thailand', 'vietnam', 'hanoi', 'manila', 'philippines',
  'australia', 'sydney', 'melbourne', 'dubai', 'europe', 'asia'
];

// Map cities to their parent countries (to avoid "Madrid & Spain" redundancy)
const cityToCountry: Record<string, string> = {
  'tokyo': 'japan', 'kyoto': 'japan', 'osaka': 'japan',
  'paris': 'france',
  'london': 'uk', 'england': 'uk',
  'rome': 'italy', 'milan': 'italy', 'florence': 'italy', 'venice': 'italy',
  'barcelona': 'spain', 'madrid': 'spain',
  'berlin': 'germany', 'munich': 'germany',
  'amsterdam': 'netherlands',
  'bangkok': 'thailand',
  'seoul': 'korea',
  'taipei': 'taiwan',
  'bali': 'indonesia',
  'hanoi': 'vietnam', 'ho chi minh': 'vietnam',
  'manila': 'philippines',
  'sydney': 'australia', 'melbourne': 'australia',
  'hong kong': 'china',
  'new york': 'usa', 'los angeles': 'usa', 'chicago': 'usa',
  'san francisco': 'usa', 'miami': 'usa', 'las vegas': 'usa',
};

// Filter out redundant locations (city + its country)
function filterRedundantLocations(locations: string[]): string[] {
  const filtered = locations.filter(loc => {
    const country = cityToCountry[loc];
    // If this is a city, check if its country is also in the list
    if (country && locations.includes(country)) {
      return false; // Remove the city, keep the country
    }
    return true;
  });
  return filtered;
}

// Extract location from video title (e.g., "Best Food in Tokyo" -> "Tokyo")
function extractLocationFromTitle(title: string): string | null {
  const lowerTitle = title.toLowerCase();

  // First, check for "X & Y" or "X and Y" pattern (multi-city trips)
  const multiCityMatch = lowerTitle.match(/(?:go(?:ing)? to|visit(?:ing)?)\s+([a-z\s]+?)\s*[&+]\s*([a-z\s]+?)(?:\s*[\(\[|!?,.]|$)/i);
  if (multiCityMatch) {
    const city1 = multiCityMatch[1].trim();
    const city2 = multiCityMatch[2].trim();
    if (knownLocations.includes(city1) && knownLocations.includes(city2)) {
      return `${toTitleCase(city1)} & ${toTitleCase(city2)}`;
    }
    if (knownLocations.includes(city1)) {
      return toTitleCase(city1);
    }
    if (knownLocations.includes(city2)) {
      return toTitleCase(city2);
    }
  }

  // Check for known locations anywhere in the title
  for (const loc of knownLocations) {
    if (lowerTitle.includes(loc)) {
      // Check if there are multiple known locations
      const foundLocations = knownLocations.filter(l => lowerTitle.includes(l) && l.length > 3);
      if (foundLocations.length >= 2) {
        // Filter out redundant city+country combos (e.g., "Madrid & Spain" -> "Spain")
        const filtered = filterRedundantLocations(foundLocations);
        if (filtered.length >= 2) {
          // Return the two most prominent ones
          const sorted = filtered.sort((a, b) => b.length - a.length).slice(0, 2);
          return sorted.map(l => toTitleCase(l)).join(' & ');
        } else if (filtered.length === 1) {
          return toTitleCase(filtered[0]);
        }
      }
      return toTitleCase(loc);
    }
  }

  // Fallback patterns
  const patterns = [
    /(?:week|days?|hours?|time)\s+in\s+([a-zA-Z\s]+?)(?:\s*[-|!?,.*⋆𓇼\(]|$)/i,
    /(?:go(?:ing)? to|visit(?:ing)?|exploring|travel(?:ing)? to)\s+([a-zA-Z\s]+?)(?:\s*[-|!?,.\(&]|$)/i,
    /(?:best|top|ultimate)\s+.*?\s+(?:in|of)\s+([a-zA-Z\s]+?)(?:\s*[-|!?,.]|$)/i,
  ];

  for (const pattern of patterns) {
    const match = title.match(pattern);
    if (match && match[1]) {
      const location = match[1].trim();
      // Skip common non-location words
      if (/^(the|a|an|my|our|this|that|travel|vlog|studio|warner|bros|food|tour)$/i.test(location)) {
        continue;
      }
      // Validate it looks like a location
      if (location.length > 2 && location.length < 30) {
        return toTitleCase(location);
      }
    }
  }
  return null;
}

function ProcessingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const youtubeUrl = searchParams.get('url') || '';
  const { user } = useAuth();

  const [steps, setSteps] = useState<ProcessingStep[]>([
    { id: 'transcript', label: 'Watching video', status: 'pending' },
    { id: 'analyze', label: 'Analyzing content', status: 'pending' },
    { id: 'geocode', label: 'Pinning locations', status: 'pending' },
  ]);
  const [progress, setProgress] = useState(0);
  const [progressMessage, setProgressMessage] = useState('Starting...');
  const [magicMessageIndex, setMagicMessageIndex] = useState(0);

  // Elegant rotating messages
  const magicMessages = [
    "Watching your video...",
    "Discovering hidden gems...",
    "Finding the best spots...",
    "Almost there...",
    "Just a moment more...",
    "Uncovering local favorites...",
    "Mapping out adventures...",
    "So close now...",
  ];
  const [error, setError] = useState('');
  const [videoTitle, setVideoTitle] = useState<string | null>(null);
  const [videoLocation, setVideoLocation] = useState<string | null>(null);
  const [displayCount, setDisplayCount] = useState(0); // Animated display value
  const [targetCount, setTargetCount] = useState(0); // Target value to animate to
  const locationCountRef = useRef(0); // Track highest location count (never decrease)
  const [cachedLocations, setCachedLocations] = useState<Location[]>([]); // Show cached results while loading

  // Animate the counter incrementing up to target
  useEffect(() => {
    if (targetCount > displayCount) {
      // Calculate animation speed based on difference
      const diff = targetCount - displayCount;
      const delay = diff > 10 ? 30 : diff > 5 ? 50 : 80; // Faster for larger jumps

      const timer = setTimeout(() => {
        setDisplayCount(prev => Math.min(prev + 1, targetCount));
      }, delay);
      return () => clearTimeout(timer);
    }
  }, [displayCount, targetCount]);

  // Only update target count if new value is higher (monotonic increase)
  const updateLocationCount = (newCount: number) => {
    if (newCount > locationCountRef.current) {
      locationCountRef.current = newCount;
      setTargetCount(newCount); // Triggers animation
    }
  };
  const [estimatedTime, setEstimatedTime] = useState<string | null>(null);
  const processingRef = useRef(false);
  const progressIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const currentProgressRef = useRef(0); // Track actual current progress

  // Smooth progress animation while waiting
  const startProgressAnimation = (from: number, to: number, durationMs: number) => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
    }

    // Use the tracked progress if it's higher than 'from'
    const actualFrom = Math.max(from, currentProgressRef.current);
    if (actualFrom >= to) return; // Already past target

    const steps = 20;
    const increment = (to - actualFrom) / steps;
    const intervalMs = durationMs / steps;
    let current = actualFrom;

    progressIntervalRef.current = setInterval(() => {
      current += increment;
      if (current >= to) {
        current = to;
        if (progressIntervalRef.current) {
          clearInterval(progressIntervalRef.current);
        }
      }
      currentProgressRef.current = Math.round(current);
      setProgress(Math.round(current));
    }, intervalMs);
  };

  // Update ref when setting progress directly
  const setProgressWithRef = (value: number) => {
    currentProgressRef.current = value;
    setProgress(value);
  };

  // Cleanup interval on unmount
  useEffect(() => {
    return () => {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
      }
    };
  }, []);

  // Rotate magic messages every 6 seconds
  useEffect(() => {
    const messageInterval = setInterval(() => {
      setMagicMessageIndex(prev => (prev + 1) % magicMessages.length);
    }, 6000);
    return () => clearInterval(messageInterval);
  }, [magicMessages.length]);

  // Calculate estimated processing time based on video duration
  const calculateEstimatedTime = (durationMinutes: number): string => {
    if (durationMinutes <= 0) return '30 seconds - 1 minute';
    if (durationMinutes <= 10) return '30 - 45 seconds';
    if (durationMinutes <= 30) return '45 seconds - 1.5 minutes';
    if (durationMinutes <= 60) return '1.5 - 2.5 minutes';
    return '2 - 4 minutes';
  };

  // Fetch video title immediately using YouTube oEmbed
  useEffect(() => {
    if (!youtubeUrl) return;

    const fetchTitle = async () => {
      try {
        const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(youtubeUrl)}&format=json`;
        const response = await fetch(oembedUrl);
        if (response.ok) {
          const data = await response.json();
          setVideoTitle(data.title);
          const location = extractLocationFromTitle(data.title);
          setVideoLocation(location);
        }
      } catch (e) {
        console.log('Could not fetch video title:', e);
      }
    };

    fetchTitle();
  }, [youtubeUrl]);

  useEffect(() => {
    if (!youtubeUrl) {
      router.push('/');
      return;
    }

    if (processingRef.current) {
      return;
    }
    processingRef.current = true;
    processVideo();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [youtubeUrl]);

  const updateStepStatus = (stepId: string, status: ProcessingStep['status']) => {
    setSteps(prev =>
      prev.map(step => (step.id === stepId ? { ...step, status } : step))
    );
  };

  const processVideo = async () => {
    try {
      updateStepStatus('transcript', 'loading');
      setProgressWithRef(10);
      setProgressMessage('Connecting...');

      const response = await fetch('/api/process-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ youtubeUrl, userId: user?.uid }),
      });

      if (!response.ok) {
        throw new Error('Failed to connect to processing server');
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('Failed to read response stream');
      }

      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              handleStreamEvent(data);
            } catch (e) {
              console.error('Failed to parse stream data:', e);
            }
          }
        }
      }
    } catch (err: unknown) {
      console.error('Processing error:', err);
      const error = err as { message?: string };
      setError(error.message || 'Something went wrong while processing the video');

      const loadingStep = steps.find(s => s.status === 'loading');
      if (loadingStep) {
        updateStepStatus(loadingStep.id, 'error');
      }
    }
  };

  const handleStreamEvent = (data: {
    type: string;
    message?: string;
    tier?: number;
    locationCount?: number;
    totalLocationCount?: number;
    videoTitle?: string;
    durationMinutes?: number;
    locations?: Location[];
    newLocations?: Location[];
    youtubeUrl?: string;
    primaryLocation?: string;
    ocrPending?: boolean;
    error?: string;
    debug?: object;
    gapFillDebug?: object;
  }) => {
    switch (data.type) {
      case 'status':
        setProgressMessage(data.message || 'Processing...');
        if (data.tier === 1) {
          updateStepStatus('transcript', 'loading');
          if (currentProgressRef.current < 20) {
            setProgressWithRef(20);
          }
        } else if (data.tier === 2) {
          updateStepStatus('transcript', 'complete');
          updateStepStatus('analyze', 'loading');
          // Only set to 50% and animate if we're below that
          if (currentProgressRef.current < 50) {
            setProgressWithRef(50);
            startProgressAnimation(50, 70, 30000);
          } else if (currentProgressRef.current < 70) {
            // Continue animating to 70 from current position
            startProgressAnimation(currentProgressRef.current, 70, 15000);
          }
        } else if (data.tier === 3) {
          // Tier 3 is captions - only animate if below 80%
          if (currentProgressRef.current < 80) {
            startProgressAnimation(currentProgressRef.current, 80, 10000);
          }
        } else if (data.tier === 4) {
          // Geocoding - only animate if below 95%
          updateStepStatus('analyze', 'complete');
          updateStepStatus('geocode', 'loading');
          if (currentProgressRef.current < 95) {
            startProgressAnimation(currentProgressRef.current, 95, 8000);
          }
        }
        if (data.locationCount !== undefined) {
          updateLocationCount(data.locationCount);
        }
        break;

      case 'videoInfo':
        if (data.videoTitle) {
          setVideoTitle(data.videoTitle);
          const location = extractLocationFromTitle(data.videoTitle);
          if (location) {
            setVideoLocation(location);
          }
        }
        if (data.durationMinutes !== undefined) {
          setEstimatedTime(calculateEstimatedTime(data.durationMinutes));
        }
        break;

      case 'title':
        if (data.videoTitle) {
          setVideoTitle(data.videoTitle);
          const location = extractLocationFromTitle(data.videoTitle);
          if (location) {
            setVideoLocation(location);
          }
        }
        break;

      case 'progress':
        setProgressMessage(data.message || 'Finding locations...');
        if (data.locationCount !== undefined) {
          updateLocationCount(data.locationCount);
        }
        break;

      case 'cached_locations':
        // Show cached locations immediately while we process for more
        if (data.locations && data.locations.length > 0) {
          setCachedLocations(data.locations);
          if (data.videoTitle) {
            setVideoTitle(data.videoTitle);
            const location = extractLocationFromTitle(data.videoTitle);
            if (location) setVideoLocation(location);
          }
          if (data.locationCount !== undefined) {
            updateLocationCount(data.locationCount);
          }
          setProgressMessage(data.message || 'Finding more locations...');
        }
        break;

      case 'partial_complete': {
        // Partial results ready (Tier 1 + 3) - navigate to results immediately
        // OCR continues in background
        updateStepStatus('transcript', 'complete');
        updateStepStatus('analyze', 'complete');
        updateStepStatus('geocode', 'complete');
        setProgressWithRef(80);
        setProgressMessage('Adding more locations...');

        if (data.locationCount !== undefined) {
          updateLocationCount(data.locationCount);
        }

        if (data.debug) {
          console.log('Partial Processing Debug Info:', data.debug);
        }

        const partialResults = {
          locations: data.locations,
          videoTitle: data.videoTitle,
          youtubeUrl: data.youtubeUrl,
          primaryLocation: data.primaryLocation,
          ocrPending: data.ocrPending || false,
          debug: data.debug,
        };

        sessionStorage.setItem('nicerec-results', JSON.stringify(partialResults));

        // Navigate to results - user can see locations immediately
        // OCR may still find more, but we don't wait
        setTimeout(() => {
          router.replace('/results');
        }, 300);
        break;
      }

      case 'location_update': {
        // New locations found from OCR - update sessionStorage
        // Results page can poll for updates
        if (data.newLocations && data.newLocations.length > 0) {
          console.log(`OCR found ${data.newLocations.length} more locations`);

          // Get existing results and merge new locations
          const existingJson = sessionStorage.getItem('nicerec-results');
          if (existingJson) {
            const existing = JSON.parse(existingJson);
            const existingNames = new Set(existing.locations.map((l: Location) => l.name.toLowerCase()));
            const uniqueNew = data.newLocations.filter(l => !existingNames.has(l.name.toLowerCase()));

            if (uniqueNew.length > 0) {
              existing.locations = [...existing.locations, ...uniqueNew];
              existing.ocrPending = false; // Gap-fill complete
              // Store gap-fill debug data
              if (data.gapFillDebug) {
                existing.debug = { ...(existing.debug || {}), gapFillDebug: data.gapFillDebug };
              }
              sessionStorage.setItem('nicerec-results', JSON.stringify(existing));

              // Dispatch storage event for results page to detect
              window.dispatchEvent(new StorageEvent('storage', {
                key: 'nicerec-results',
                newValue: JSON.stringify(existing),
              }));
            }
          }
        }

        if (data.totalLocationCount !== undefined) {
          updateLocationCount(data.totalLocationCount);
        }
        break;
      }

      case 'complete':
        // Clear any progress animation
        if (progressIntervalRef.current) {
          clearInterval(progressIntervalRef.current);
        }
        updateStepStatus('transcript', 'complete');
        updateStepStatus('analyze', 'complete');
        updateStepStatus('geocode', 'complete');
        setProgressWithRef(100);
        setProgressMessage('Complete!');

        if (data.locationCount !== undefined) {
          updateLocationCount(data.locationCount);
        }

        // Log debug info
        if (data.debug) {
          console.log('Processing Debug Info:', data.debug);
        }

        const results = {
          locations: data.locations,
          videoTitle: data.videoTitle,
          youtubeUrl: data.youtubeUrl,
          primaryLocation: data.primaryLocation,
          ocrPending: data.ocrPending ?? false, // May be true if auto gap-fill is running
          debug: data.debug,
        };

        sessionStorage.setItem('nicerec-results', JSON.stringify(results));

        // Dispatch storage event for results page to detect completion
        window.dispatchEvent(new StorageEvent('storage', {
          key: 'nicerec-results',
          newValue: JSON.stringify(results),
        }));

        // Only navigate if not already on results page
        // (partial_complete may have already navigated)
        if (window.location.pathname === '/processing') {
          setTimeout(() => {
            router.replace('/results');
          }, 500);
        }
        break;

      case 'error':
        setError(data.error || 'An error occurred');
        const loadingStep = steps.find(s => s.status === 'loading');
        if (loadingStep) {
          updateStepStatus(loadingStep.id, 'error');
        }
        break;
    }
  };

  // Pixel art icons for each step
  const PixelSparkle = ({ color = '#FFD700' }: { color?: string }) => (
    <svg width="26" height="26" viewBox="0 0 16 16" style={{ imageRendering: 'pixelated' }}>
      {/* Center sparkle - 4 pointed star */}
      <rect x="7" y="2" width="2" height="3" fill={color}/>
      <rect x="7" y="11" width="2" height="3" fill={color}/>
      <rect x="2" y="7" width="3" height="2" fill={color}/>
      <rect x="11" y="7" width="3" height="2" fill={color}/>
      {/* Center bright point */}
      <rect x="6" y="6" width="4" height="4" fill={color}/>
      <rect x="7" y="7" width="2" height="2" fill="#FFFFFF"/>
      {/* Diagonal accents */}
      <rect x="4" y="4" width="2" height="2" fill={color}/>
      <rect x="10" y="4" width="2" height="2" fill={color}/>
      <rect x="4" y="10" width="2" height="2" fill={color}/>
      <rect x="10" y="10" width="2" height="2" fill={color}/>
      {/* Small sparkle dots */}
      <rect x="3" y="3" width="1" height="1" fill="#FFF8DC"/>
      <rect x="12" y="3" width="1" height="1" fill="#FFF8DC"/>
      <rect x="3" y="12" width="1" height="1" fill="#FFF8DC"/>
      <rect x="12" y="12" width="1" height="1" fill="#FFF8DC"/>
    </svg>
  );

  const PixelFlower = ({ color = '#9B59B6' }: { color?: string }) => (
    <svg width="26" height="26" viewBox="0 0 16 16" style={{ imageRendering: 'pixelated' }}>
      {/* Stem */}
      <rect x="7" y="9" width="2" height="5" fill="#7BC96F"/>
      <rect x="6" y="14" width="4" height="1" fill="#7BC96F"/>
      {/* Leaf */}
      <rect x="9" y="11" width="2" height="1" fill="#7BC96F"/>
      <rect x="10" y="10" width="2" height="1" fill="#7BC96F"/>
      {/* Petals - coral/pink color */}
      <rect x="6" y="2" width="4" height="2" fill={color}/>
      <rect x="4" y="4" width="2" height="4" fill={color}/>
      <rect x="10" y="4" width="2" height="4" fill={color}/>
      <rect x="6" y="8" width="4" height="2" fill={color}/>
      <rect x="5" y="3" width="2" height="2" fill={color}/>
      <rect x="9" y="3" width="2" height="2" fill={color}/>
      <rect x="5" y="7" width="2" height="2" fill={color}/>
      <rect x="9" y="7" width="2" height="2" fill={color}/>
      {/* Petal highlights */}
      <rect x="6" y="2" width="1" height="1" fill="#BB8FCE"/>
      <rect x="4" y="4" width="1" height="1" fill="#BB8FCE"/>
      {/* Center - yellow */}
      <rect x="6" y="4" width="4" height="4" fill="#FFD700"/>
      <rect x="7" y="5" width="2" height="2" fill="#FFA500"/>
    </svg>
  );

  const PixelHouse = ({ color = '#FF6B6B' }: { color?: string }) => (
    <svg width="26" height="26" viewBox="0 0 16 16" style={{ imageRendering: 'pixelated' }}>
      {/* Roof */}
      <rect x="7" y="1" width="2" height="2" fill={color}/>
      <rect x="5" y="3" width="6" height="2" fill={color}/>
      <rect x="3" y="5" width="10" height="2" fill={color}/>
      {/* Roof highlight */}
      <rect x="5" y="3" width="2" height="1" fill="#FF8E8E"/>
      {/* House body */}
      <rect x="3" y="7" width="10" height="7" fill="#FFF8E7"/>
      {/* Door */}
      <rect x="7" y="10" width="3" height="4" fill="#8B6914"/>
      <rect x="9" y="11" width="1" height="1" fill="#FFD700"/>
      {/* Window */}
      <rect x="4" y="8" width="2" height="2" fill="#6BB9F0"/>
      <rect x="4" y="9" width="1" height="1" fill="#FFFFFF"/>
      {/* Chimney */}
      <rect x="10" y="2" width="2" height="3" fill="#A67C00"/>
      {/* Ground */}
      <rect x="1" y="14" width="14" height="1" fill="#7BC96F"/>
    </svg>
  );

  const getStepIcon = (step: ProcessingStep) => {
    const { id, status } = step;

    // Get the appropriate pixel icon based on step id
    const getPixelIcon = (isActive: boolean) => {
      const activeColor = isActive ? undefined : '#D1D5DB';
      switch (id) {
        case 'transcript':
          return <PixelSparkle color={activeColor} />;
        case 'analyze':
          return <PixelFlower color={activeColor} />;
        case 'geocode':
          return <PixelHouse color={activeColor} />;
        default:
          return <PixelSparkle color={activeColor} />;
      }
    };

    switch (status) {
      case 'loading':
        return (
          <div className="relative">
            {getPixelIcon(true)}
            <div className="absolute -top-1 -right-1 w-[10px] h-[10px] border-2 border-[#1A1A1A] border-t-transparent rounded-full animate-spin bg-white" />
          </div>
        );
      case 'complete':
        return (
          <div className="relative">
            {getPixelIcon(true)}
            <div className="absolute -top-1 -right-1 w-[12px] h-[12px] rounded-full bg-[#059669] flex items-center justify-center">
              <svg className="w-[8px] h-[8px] text-white" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
              </svg>
            </div>
          </div>
        );
      case 'error':
        return (
          <div className="relative">
            {getPixelIcon(true)}
            <div className="absolute -top-1 -right-1 w-[12px] h-[12px] rounded-full bg-[#DC2626] flex items-center justify-center">
              <svg className="w-[8px] h-[8px] text-white" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
              </svg>
            </div>
          </div>
        );
      default:
        return getPixelIcon(false);
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-[420px]">

        {/* Header */}
        <header className="text-center mb-[42px]">
          {error ? (
            <>
              {/* Error State */}
              <div className="mb-[26px] inline-flex items-center justify-center w-[68px] h-[68px] rounded-2xl bg-[#FEF2F2] border border-[#FECACA]">
                <svg className="w-[28px] h-[28px] text-[#DC2626]" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
              </div>

              <p className="text-[16px] text-[#DC2626] leading-relaxed mb-[16px]">{error}</p>
              <button
                onClick={() => router.push('/')}
                className="px-[20px] py-[10px] bg-[#1A1A1A] text-white text-[14px] font-medium rounded-xl hover:bg-[#333] transition-colors"
              >
                Try another video
              </button>
            </>
          ) : (
            <>
              {/* Processing State */}
              <div className="mb-[26px] inline-flex items-center justify-center w-[68px] h-[68px] rounded-2xl bg-[#FAF9F6] border border-[#E8E8E8]">
                <div className="w-[26px] h-[26px] border-[3px] border-[#1A1A1A] border-t-transparent rounded-full animate-spin" />
              </div>

              <h1 className="text-[26px] font-semibold tracking-tight text-[#1A1A1A] mb-[10px]">
                {videoLocation ? `Processing your ${videoLocation} video` : 'Processing Video'}
              </h1>
              <p className="text-[15px] text-[#9CA3AF] italic mb-[6px]">
                Sit back and relax
              </p>
              <p className="text-[16px] text-[#6B7280]">
                {videoTitle || magicMessages[magicMessageIndex]}
              </p>

              {/* Location Counter */}
              {displayCount > 0 && (
                <div className="mt-[16px] inline-flex items-center gap-[8px] px-[16px] py-[8px] bg-[#ECFDF5] rounded-full">
                  <span className="text-[24px] font-bold text-[#059669]">{displayCount}</span>
                  <span className="text-[14px] text-[#059669]">locations found</span>
                </div>
              )}

              {/* Progress Bar */}
              <div className="mt-[26px] flex items-center gap-[16px]">
                <div className="flex-1 h-[6px] bg-[#F5F2E8] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1A1A1A] rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <span className="text-[13px] font-medium text-[#1A1A1A] min-w-[42px] text-right tabular-nums">
                  {Math.round(progress)}%
                </span>
              </div>

              {/* Estimated Time */}
              {estimatedTime && progress < 100 && (
                <p className="mt-[12px] text-[13px] text-[#9CA3AF]">
                  Estimated time: {estimatedTime}
                </p>
              )}
            </>
          )}
        </header>

        {/* Steps - hidden on error */}
        {!error && <section className="mb-[26px]">
          <div className="space-y-[16px]">
            {steps.map((step) => (
              <div
                key={step.id}
                className={`
                  flex items-center gap-[16px] p-[16px] rounded-xl
                  transition-all duration-200
                  ${step.status === 'loading' ? 'bg-[#FAF9F6] border border-[#E8E8E8]' : ''}
                  ${step.status === 'complete' ? 'bg-[#ECFDF5]/50' : ''}
                  ${step.status === 'error' ? 'bg-[#FEF2F2]' : ''}
                `}
              >
                <div className="flex-shrink-0">
                  {getStepIcon(step)}
                </div>
                <div className="flex-1 min-w-0">
                  <p
                    className={`
                      text-[16px] leading-tight
                      ${step.status === 'loading' ? 'text-[#1A1A1A] font-medium' : ''}
                      ${step.status === 'complete' ? 'text-[#059669]' : ''}
                      ${step.status === 'error' ? 'text-[#DC2626]' : ''}
                      ${step.status === 'pending' ? 'text-[#9CA3AF]' : ''}
                    `}
                  >
                    {step.label}
                  </p>
                  {step.status === 'loading' && (
                    <p className="text-[13px] text-[#9CA3AF] mt-[4px] transition-opacity duration-500">{magicMessages[magicMessageIndex]}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>}

        {/* Cached Locations Preview */}
        {cachedLocations.length > 0 && (
          <section className="mb-[26px] p-[16px] bg-[#FAF9F6] rounded-xl border border-[#E8E8E8]">
            <div className="flex items-center gap-[8px] mb-[12px]">
              <PixelHouse color="#059669" />
              <span className="text-[14px] font-medium text-[#1A1A1A]">
                Previously found locations
              </span>
              <span className="text-[12px] text-[#9CA3AF]">
                (searching for more...)
              </span>
            </div>
            <div className="space-y-[8px]">
              {cachedLocations.slice(0, 5).map((loc, idx) => (
                <div key={idx} className="flex items-center gap-[8px] text-[13px]">
                  <span className="text-[#6B7280]">📍</span>
                  <span className="text-[#1A1A1A] truncate">{loc.name}</span>
                  {loc.area && (
                    <span className="text-[#9CA3AF] text-[12px]">• {loc.area}</span>
                  )}
                </div>
              ))}
              {cachedLocations.length > 5 && (
                <p className="text-[12px] text-[#9CA3AF] mt-[4px]">
                  +{cachedLocations.length - 5} more locations...
                </p>
              )}
            </div>
          </section>
        )}

        {/* Error message is now shown in the header */}

        {/* URL Display */}
        <div className="flex items-center gap-[10px] px-[16px] py-[12px] bg-[#FAF9F6] rounded-xl border border-[#E8E8E8]">
          <svg className="w-[20px] h-[20px] text-[#DC2626] flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0-3.897.266-4.356 2.62-4.385 8.816.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0 3.897-.266 4.356-2.62 4.385-8.816-.029-6.185-.484-8.549-4.385-8.816zm-10.615 12.816v-8l8 3.993-8 4.007z"/>
          </svg>
          <p className="text-[13px] text-[#6B7280] truncate flex-1">{youtubeUrl}</p>
        </div>

      </div>
    </main>
  );
}

export default function ProcessingPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen flex flex-col items-center justify-center px-6 py-16">
        <div className="w-[26px] h-[26px] border-[3px] border-[#1A1A1A] border-t-transparent rounded-full animate-spin" />
      </main>
    }>
      <ProcessingContent />
    </Suspense>
  );
}
