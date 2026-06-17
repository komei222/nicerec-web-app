'use client';

import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Location } from '@/lib/types';
import { useAuth } from '@/lib/auth-context';
import { saveList, addConversionHistory } from '@/lib/list-storage-service';
import { trackVideoProcessed, trackExport, trackListSaved } from '@/lib/analytics';
import { useActiveProcessing } from '@/lib/use-active-processing';
import { extractVideoId } from '@/lib/youtube-service';

const FREE_EXTRACTIONS_KEY = 'nicerec-free-extractions';
const CREDIT_USED_KEY = 'nicerec-credit-used';
const DEFAULT_FREE_COUNT = 2;

interface OcrChunkResult {
  chunk: number;
  time: string;
  success: boolean;
  timedOut: boolean;
}

interface OcrChunkDebugInfo {
  processingTimeSeconds?: number;
  totalTimeSeconds?: number;
  chunksProcessed?: number;
  successfulChunks?: number;
  timedOutChunks?: number;
  chunkResults?: OcrChunkResult[];
}

interface OcrDebugRun {
  runNumber: number;
  ocrTextLength: number;
  ocrApiDurationMs: number;
  ocrDownloadTimeMs?: number;
  ocrTimedOut: boolean;
  locationsExtracted: number;
  locationsAfterGeocode: number;
  flyChunkDebug?: OcrChunkDebugInfo;
  timestamp: string;
}

interface GapFillDebug {
  ocrDurationMs: number;
  ocrTextLength: number;
  totalDurationMs: number;
  newLocationsFound: number;
  flyChunks?: OcrChunkDebugInfo;
}

interface DebugInfo {
  tier1?: {
    duration: string;
    durationMs: number;
    locationsFound: number;
    descriptionLength: number;
    breakdown?: {
      youtubeApiFetch: string;
      claudeExtraction: string;
    };
  };
  tier2?: {
    used: boolean;
    duration: string;
    durationMs: number;
    locationsFound: number;
    ocrTextLength: number;
    ocrTimedOut?: boolean;
    ocrChunkDebug?: OcrChunkDebugInfo;
    ocrDownloadTimeMs?: number;
    breakdown?: {
      ocrDownloadTime?: string;
      ocrApiWait: string;
      claudeExtraction: string;
    };
  };
  tier3?: {
    used: boolean;
    skippedForGapFilling?: boolean;
    duration: string;
    durationMs: number;
    locationsFound: number;
    supadataTextLength: number;
    breakdown?: {
      supadataApiWait: string;
      claudeExtraction: string;
    };
  };
  other?: {
    googlePlacesVerification: string;
    geocoding: string;
    cacheSave: string;
  };
  total?: {
    duration: string;
    durationMs: number;
    totalLocations: number;
    coveragePasses: number;
    isGapFilling: boolean;
    cachedPassesRead?: number;
    hadCachedResult?: boolean;
    filterPipeline?: string;
    postGeocodePipeline?: string;
    videoDurationSeconds?: number;
  };
  cached?: boolean;
  coveragePasses?: number;
  originalProcessingTime?: number;
  ocrDebugRuns?: OcrDebugRun[];
  debugLogs?: Record<string, unknown>[];
  gapFillDebug?: GapFillDebug;
}

interface Results {
  locations: Location[];
  videoTitle: string;
  youtubeUrl: string;
  primaryLocation?: string;
  ocrPending?: boolean;
  debug?: DebugInfo;
}

const categoryStyles: Record<string, { icon: string; bg: string; border: string; iconBg: string }> = {
  food: { icon: '🍽️', bg: 'bg-[#FEF7ED]', border: 'hover:border-[#FDBA74]', iconBg: 'bg-[#FFF7ED] border-[#FED7AA]' },
  restaurant: { icon: '🍽️', bg: 'bg-[#FEF7ED]', border: 'hover:border-[#FDBA74]', iconBg: 'bg-[#FFF7ED] border-[#FED7AA]' },
  cafe: { icon: '☕', bg: 'bg-[#FEF7ED]', border: 'hover:border-[#FDBA74]', iconBg: 'bg-[#FFF7ED] border-[#FED7AA]' },
  attraction: { icon: '🏛️', bg: 'bg-[#EFF6FF]', border: 'hover:border-[#93C5FD]', iconBg: 'bg-[#EFF6FF] border-[#BFDBFE]' },
  hotel: { icon: '🏨', bg: 'bg-[#F5F3FF]', border: 'hover:border-[#C4B5FD]', iconBg: 'bg-[#F5F3FF] border-[#DDD6FE]' },
  shopping: { icon: '🛍️', bg: 'bg-[#FDF2F8]', border: 'hover:border-[#F9A8D4]', iconBg: 'bg-[#FDF2F8] border-[#FBCFE8]' },
  viewpoint: { icon: '🌅', bg: 'bg-[#ECFDF5]', border: 'hover:border-[#6EE7B7]', iconBg: 'bg-[#ECFDF5] border-[#A7F3D0]' },
  neighborhood: { icon: '📍', bg: 'bg-[#FAF9F6]', border: 'hover:border-[#E8E8E8]', iconBg: 'bg-white border-[#E8E8E8]' },
  default: { icon: '📍', bg: 'bg-[#FAF9F6]', border: 'hover:border-[#E8E8E8]', iconBg: 'bg-white border-[#E8E8E8]' },
};

function getCategoryStyle(category: string): { icon: string; bg: string; border: string; iconBg: string } {
  const lowerCategory = category.toLowerCase();
  for (const [key, style] of Object.entries(categoryStyles)) {
    if (lowerCategory.includes(key)) {
      return style;
    }
  }
  return categoryStyles.default;
}

function removeTrailingPeriod(text: string): string {
  return text.replace(/\.\s*$/, '');
}

// Check if a location is too broad (country, continent, region, neighborhood, district, city)
function isBroadLocation(location: Location): boolean {
  const category = location.category.toLowerCase();
  // Filter out countries, continents, regions, neighborhoods, districts, cities
  if (
    category === 'country' ||
    category === 'continent' ||
    category === 'region' ||
    category === 'neighborhood' ||
    category === 'district' ||
    category === 'city' ||
    category === 'area' ||
    category === 'town'
  ) {
    return true;
  }
  // Also check for common broad location patterns in the name
  const broadPatterns = /^(france|germany|italy|switzerland|spain|portugal|japan|china|usa|uk|england|europe|asia|africa|america|tokyo|kyoto|osaka|yokohama|ginza|shibuya|shinjuku|asakusa|harajuku|akihabara|roppongi|ueno)$/i;
  return broadPatterns.test(location.name.trim());
}

// Known neighborhoods/districts for smart grouping
const KNOWN_AREAS = [
  // Tokyo - distinctive names
  'Shinjuku', 'Shibuya', 'Harajuku', 'Ginza', 'Asakusa', 'Akihabara', 'Roppongi',
  'Ikebukuro', 'Ueno', 'Odaiba', 'Omotesando', 'Ebisu', 'Meguro', 'Nakano',
  'Shimokitazawa', 'Kichijoji', 'Daikanyama', 'Nakameguro', 'Kabukicho',
  'Marunouchi', 'Nihonbashi', 'Yurakucho', 'Shinagawa', 'Gotanda', 'Tsukiji',
  // Kanagawa
  'Kamakura', 'Yokohama', 'Enoshima', 'Hakone',
  // Kyoto
  'Gion', 'Arashiyama', 'Fushimi', 'Higashiyama', 'Kiyomizu',
  // Osaka
  'Dotonbori', 'Namba', 'Umeda', 'Shinsekai', 'Tennoji',
  // Hokkaido
  'Otaru', 'Furano', 'Biei', 'Niseko', 'Noboribetsu', 'Hakodate',
  // Other Japan
  'Nara', 'Kobe', 'Hiroshima', 'Fukuoka', 'Sapporo', 'Okinawa',
  // Seoul
  'Gangnam', 'Hongdae', 'Myeongdong', 'Insadong', 'Itaewon', 'Bukchon',
  // Bangkok
  'Sukhumvit', 'Silom', 'Khao San', 'Chatuchak',
  // Singapore
  'Orchard', 'Marina Bay', 'Chinatown', 'Little India',
  // Rome
  'Trastevere', 'Prati', 'Testaccio', 'Monti', 'Esquilino', 'Borgo',
  'Trevi', 'Navona', 'Campo de\' Fiori', 'Pantheon', 'Vatican', 'Vaticano',
  'Porta Angelica', 'Cola di Rienzo', 'Flaminio', 'Parioli', 'Aventino',
  // Paris
  'Marais', 'Montmartre', 'Saint-Germain', 'Latin Quarter', 'Bastille',
  'Belleville', 'Oberkampf', 'Pigalle', 'Opéra', 'Champs-Élysées',
  'Le Marais', 'Île de la Cité', 'Batignolles', 'Bercy',
  // London
  'Soho', 'Covent Garden', 'Shoreditch', 'Camden', 'Notting Hill',
  'Mayfair', 'Kensington', 'Chelsea', 'Brixton', 'Hackney',
  'Marylebone', 'Fitzrovia', 'Bloomsbury', 'Westminster', 'Southwark',
  'Greenwich', 'Hampstead', 'Islington', 'Bermondsey', 'Peckham',
  // Barcelona
  'Gothic Quarter', 'El Born', 'Eixample', 'Gràcia', 'Barceloneta',
  'Raval', 'Poble Sec', 'Sant Antoni', 'Sagrada Familia',
  // Amsterdam
  'Jordaan', 'De Pijp', 'Oud-West', 'Centrum', 'Vondelpark',
  // New York
  'Manhattan', 'Brooklyn', 'Williamsburg', 'SoHo', 'Tribeca',
  'East Village', 'West Village', 'Harlem', 'Bushwick', 'Dumbo',
  'Lower East Side', 'Upper East Side', 'Upper West Side', 'Midtown',
  'Greenwich Village', 'Chelsea', 'Chinatown', 'Little Italy', 'Nolita',
  // Lisbon
  'Alfama', 'Bairro Alto', 'Belém', 'Baixa', 'Chiado',
  // Istanbul
  'Sultanahmet', 'Beyoğlu', 'Karaköy', 'Kadıköy', 'Beşiktaş', 'Taksim',
  // Bali
  'Seminyak', 'Ubud', 'Canggu', 'Kuta', 'Uluwatu', 'Nusa Dua', 'Sanur',
  // Sydney / Melbourne
  'Surry Hills', 'Newtown', 'Bondi', 'Darlinghurst', 'Fitzroy', 'St Kilda', 'Collingwood',
];

// Generic ward/district names that need city context
const GENERIC_WARD_NAMES = ['Chuo', 'Minato', 'Chiyoda', 'Taito', 'Sumida', 'Setagaya', 'Nerima', 'Kita', 'Nishi', 'Higashi'];

// Map cities to help identify which city a generic ward belongs to
const CITY_IDENTIFIERS: Record<string, string[]> = {
  'Tokyo': ['Tokyo', '東京', 'Shinjuku', 'Shibuya', 'Ginza', 'Asakusa'],
  'Sapporo': ['Sapporo', '札幌', 'Hokkaido', '北海道'],
  'Osaka': ['Osaka', '大阪', 'Namba', 'Umeda', 'Dotonbori'],
  'Kyoto': ['Kyoto', '京都', 'Gion', 'Arashiyama'],
  'Fukuoka': ['Fukuoka', '福岡', 'Hakata'],
  'Nagoya': ['Nagoya', '名古屋', 'Aichi'],
  'Kobe': ['Kobe', '神戸'],
  'Yokohama': ['Yokohama', '横浜', 'Kanagawa'],
};

function extractCityFromAddress(address: string): string | null {
  const lowerAddress = address.toLowerCase();
  for (const [city, identifiers] of Object.entries(CITY_IDENTIFIERS)) {
    if (identifiers.some(id => lowerAddress.includes(id.toLowerCase()))) {
      return city;
    }
  }
  return null;
}

function extractAreaFromText(text: string, address?: string): string | null {
  const lowerText = text.toLowerCase();

  // First check for distinctive area names
  for (const area of KNOWN_AREAS) {
    if (lowerText.includes(area.toLowerCase())) {
      return area;
    }
  }

  // Check for generic ward names and add city context
  for (const ward of GENERIC_WARD_NAMES) {
    if (lowerText.includes(ward.toLowerCase())) {
      // Try to determine the city from address
      const city = address ? extractCityFromAddress(address) : null;
      if (city) {
        return `${ward}, ${city}`;
      }
      // If we can't determine city, just return the ward name
      return ward;
    }
  }

  return null;
}

// City names that are too generic to be used as areas
const GENERIC_CITY_NAMES = [
  'tokyo', 'kyoto', 'osaka', 'paris', 'london', 'new york', 'seoul', 'bangkok',
  'singapore', 'hong kong', 'taipei', 'shanghai', 'beijing', 'rome', 'milan',
  'barcelona', 'madrid', 'berlin', 'amsterdam', 'sydney', 'melbourne',
];

function isGenericArea(area: string): boolean {
  const lower = area.toLowerCase().trim();
  // Check if it's just "City" or "City, Country"
  if (GENERIC_CITY_NAMES.some(city => lower === city || lower.startsWith(city + ','))) {
    return true;
  }
  return false;
}

function groupLocationsByArea(locations: Location[]): Record<string, Location[]> {
  const groups: Record<string, Location[]> = {};

  // Deduplicate by name (case-insensitive), keep first occurrence
  const seen = new Set<string>();
  const dedupedLocations = locations.filter(loc => {
    const key = loc.name.toLowerCase().trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  for (const location of dedupedLocations) {
    if (isBroadLocation(location)) {
      continue;
    }

    // Try to find the most specific area possible
    let area = location.area;
    const geminiArea = location.area; // Save original Gemini area as fallback

    // If area is a generic city name, try to find something more specific
    if (area && isGenericArea(area)) {
      area = undefined;
    }

    if (!area) {
      // Try to extract from location name (e.g., "PARIS KIDS Harajuku")
      area = extractAreaFromText(location.name, location.address) || undefined;
    }

    if (!area && location.address) {
      // Try to extract from address (e.g., "Kamakura, Kanagawa")
      area = extractAreaFromText(location.address, location.address) || undefined;
    }

    // If still no specific area, use the Gemini-provided area (even city names)
    // "Rome" is better than "Other Locations" for a travel tool
    if (!area && geminiArea) {
      area = geminiArea;
    }

    if (area) {
      if (!groups[area]) {
        groups[area] = [];
      }
      groups[area].push(location);
    } else {
      if (!groups['Other Locations']) {
        groups['Other Locations'] = [];
      }
      groups['Other Locations'].push(location);
    }
  }

  // Sort locations within each group by timestamp (chronologically)
  for (const area of Object.keys(groups)) {
    groups[area].sort((a, b) => {
      if (a.timestampSeconds === undefined && b.timestampSeconds === undefined) return 0;
      if (a.timestampSeconds === undefined) return 1;
      if (b.timestampSeconds === undefined) return -1;
      return a.timestampSeconds - b.timestampSeconds;
    });
  }

  return groups;
}

// Country code to flag emoji mapping
const countryFlags: Record<string, string> = {
  'france': '🇫🇷', 'japan': '🇯🇵', 'usa': '🇺🇸', 'united states': '🇺🇸',
  'uk': '🇬🇧', 'united kingdom': '🇬🇧', 'england': '🇬🇧', 'italy': '🇮🇹',
  'spain': '🇪🇸', 'germany': '🇩🇪', 'china': '🇨🇳', 'south korea': '🇰🇷',
  'korea': '🇰🇷', 'thailand': '🇹🇭', 'vietnam': '🇻🇳', 'singapore': '🇸🇬',
  'malaysia': '🇲🇾', 'indonesia': '🇮🇩', 'philippines': '🇵🇭', 'australia': '🇦🇺',
  'new zealand': '🇳🇿', 'canada': '🇨🇦', 'mexico': '🇲🇽', 'brazil': '🇧🇷',
  'argentina': '🇦🇷', 'india': '🇮🇳', 'greece': '🇬🇷', 'turkey': '🇹🇷',
  'egypt': '🇪🇬', 'morocco': '🇲🇦', 'portugal': '🇵🇹', 'netherlands': '🇳🇱',
  'belgium': '🇧🇪', 'switzerland': '🇨🇭', 'austria': '🇦🇹', 'sweden': '🇸🇪',
  'norway': '🇳🇴', 'denmark': '🇩🇰', 'finland': '🇫🇮', 'ireland': '🇮🇪',
  'poland': '🇵🇱', 'czech republic': '🇨🇿', 'czechia': '🇨🇿', 'hungary': '🇭🇺',
  'croatia': '🇭🇷', 'iceland': '🇮🇸', 'taiwan': '🇹🇼', 'hong kong': '🇭🇰',
  'uae': '🇦🇪', 'united arab emirates': '🇦🇪', 'dubai': '🇦🇪', 'qatar': '🇶🇦',
  'saudi arabia': '🇸🇦', 'israel': '🇮🇱', 'russia': '🇷🇺', 'south africa': '🇿🇦',
  'peru': '🇵🇪', 'colombia': '🇨🇴', 'chile': '🇨🇱', 'cuba': '🇨🇺',
};

function getCountryFlag(primaryLocation: string | undefined): string {
  if (!primaryLocation) return '📍';

  const lower = primaryLocation.toLowerCase();
  for (const [country, flag] of Object.entries(countryFlags)) {
    if (lower.includes(country)) {
      return flag;
    }
  }
  return '📍'; // Default fallback
}

// Extract just the country from primaryLocation (e.g., "Chiang Mai, Thailand" -> "Thailand")
function getCountryFromLocation(primaryLocation: string | undefined): string | undefined {
  if (!primaryLocation) return undefined;

  const lower = primaryLocation.toLowerCase();
  for (const country of Object.keys(countryFlags)) {
    if (lower.includes(country)) {
      // Return the properly capitalized country name
      return country.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    }
  }

  // If no country found, return the last part after comma (likely the country)
  const parts = primaryLocation.split(',').map(p => p.trim());
  return parts.length > 1 ? parts[parts.length - 1] : undefined;
}

// Category filter options
const categoryFilters = [
  { id: 'all', label: 'All', icon: '📍' },
  { id: 'food', label: 'Food', icon: '🍽️' },
  { id: 'attraction', label: 'Attractions', icon: '🏛️' },
  { id: 'shopping', label: 'Shopping', icon: '🛍️' },
  { id: 'hotel', label: 'Hotels', icon: '🏨' },
  { id: 'viewpoint', label: 'Viewpoints', icon: '🌅' },
];

function matchesCategory(location: Location, filterId: string): boolean {
  if (filterId === 'all') return true;
  const category = location.category.toLowerCase();

  // Food includes restaurant, cafe, food
  if (filterId === 'food') {
    return category.includes('food') || category.includes('restaurant') || category.includes('cafe');
  }

  return category.includes(filterId);
}

export default function ResultsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [results, setResults] = useState<Results | null>(null);
  const [groupedLocations, setGroupedLocations] = useState<Record<string, Location[]>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const [activeFilter, setActiveFilter] = useState('all');
  const [activeAreaFilter, setActiveAreaFilter] = useState('all');
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [ocrPending, setOcrPending] = useState(false);
  const [newLocationsCount, setNewLocationsCount] = useState(0);
  const [showDebug, setShowDebug] = useState(false);
  const [debugCopied, setDebugCopied] = useState(false);
  const isAdmin = user?.email === 'komeiw222@gmail.com';
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackEmail, setFeedbackEmail] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);

  // Firebase realtime listener for progressive loading
  const { data: activeProcessingData } = useActiveProcessing(ocrPending ? videoId : null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // Close export menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    if (showExportMenu) {
      document.addEventListener('click', handleClickOutside);
    }
    return () => document.removeEventListener('click', handleClickOutside);
  }, [showExportMenu]);

  useEffect(() => {
    const stored = sessionStorage.getItem('nicerec-results');
    if (!stored) {
      router.push('/');
      return;
    }

    try {
      const parsed = JSON.parse(stored) as Results;
      setResults(parsed);
      setGroupedLocations(groupLocationsByArea(parsed.locations));
      setOcrPending(parsed.ocrPending || false);

      // Extract videoId for Firebase listener
      const extractedVideoId = extractVideoId(parsed.youtubeUrl);
      if (extractedVideoId) {
        setVideoId(extractedVideoId);
      }

      // Deduct credit only once per successful extraction (per video)
      // Don't deduct if no locations were found
      const videoKey = `nicerec-credit-${parsed.youtubeUrl}`;
      const creditUsedForThisVideo = sessionStorage.getItem(videoKey);

      if (!creditUsedForThisVideo && parsed.locations.length > 0) {
        const currentCredits = localStorage.getItem(FREE_EXTRACTIONS_KEY);
        const credits = currentCredits !== null ? parseInt(currentCredits, 10) : DEFAULT_FREE_COUNT;
        const newCredits = Math.max(0, credits - 1);
        localStorage.setItem(FREE_EXTRACTIONS_KEY, newCredits.toString());
        sessionStorage.setItem(videoKey, 'true');

        // Track video processed event
        trackVideoProcessed({
          videoTitle: parsed.videoTitle,
          destination: parsed.primaryLocation,
          locationCount: parsed.locations.length,
          processingTime: parsed.debug?.total?.durationMs,
        });

        // Record IP usage for non-logged-in users
        if (!user) {
          fetch('/api/check-credits', { method: 'POST' }).catch(console.error);
        }
      }

      // Auto-save to user's saved lists if logged in (always, for each video)
      if (user) {
        // Save the list automatically
        saveList({
          youtubeUrl: parsed.youtubeUrl,
          videoTitle: parsed.videoTitle,
          locations: parsed.locations,
          primaryLocation: parsed.primaryLocation,
          userId: user.uid,
        }).then(() => {
          setSaved(true);
          trackListSaved(parsed.locations.length, parsed.primaryLocation);
        }).catch(console.error);

        // Also add to conversion history (use filtered count to match saved lists display)
        const filteredCount = parsed.locations.filter((loc: Location) => !isBroadLocation(loc)).length;
        addConversionHistory({
          youtubeUrl: parsed.youtubeUrl,
          videoTitle: parsed.videoTitle,
          locationCount: filteredCount,
          primaryLocation: parsed.primaryLocation,
          userId: user.uid,
        }).catch(console.error);
      }
    } catch {
      router.push('/');
    }
  }, [router, user]);

  // Listen for storage events to receive OCR updates (from processing page)
  useEffect(() => {
    const handleStorageUpdate = (event: StorageEvent) => {
      if (event.key !== 'nicerec-results' || !event.newValue) return;

      try {
        const updated = JSON.parse(event.newValue) as Results;
        const currentCount = results?.locations.length || 0;
        const newCount = updated.locations.length;

        // Update results with new locations
        setResults(updated);
        setGroupedLocations(groupLocationsByArea(updated.locations));
        setOcrPending(updated.ocrPending || false);

        // Show how many new locations were found
        if (newCount > currentCount) {
          setNewLocationsCount(newCount - currentCount);
          // Clear the notification after 3 seconds
          setTimeout(() => setNewLocationsCount(0), 3000);
        }
      } catch (e) {
        console.error('Error parsing storage update:', e);
      }
    };

    window.addEventListener('storage', handleStorageUpdate);
    return () => window.removeEventListener('storage', handleStorageUpdate);
  }, [results?.locations.length]);

  // Listen for Firebase realtime updates (progressive loading)
  useEffect(() => {
    // If doc was deleted (cleanup), clear ocrPending
    if (!activeProcessingData && ocrPending) {
      console.log(`[RESULTS_FIREBASE] doc deleted, clearing ocrPending`);
      setOcrPending(false);
      return;
    }

    if (!activeProcessingData || activeProcessingData.locations.length === 0) return;

    const currentCount = results?.locations.length || 0;
    const newCount = activeProcessingData.locations.length;

    console.log(`[RESULTS_FIREBASE] received update: locations=${newCount} (was ${currentCount}), phase=${activeProcessingData.phase}, ocrPending=${activeProcessingData.ocrPending}`);

    // Update if we have more locations OR if OCR status changed
    if (newCount > currentCount || (ocrPending && !activeProcessingData.ocrPending)) {
      console.log(`[RESULTS_FIREBASE] applying update: +${newCount - currentCount} locations, ocrPending=${activeProcessingData.ocrPending}`);
      setResults(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          locations: activeProcessingData.locations,
          primaryLocation: activeProcessingData.primaryLocation || prev.primaryLocation,
          ocrPending: activeProcessingData.ocrPending,
        };
      });
      setGroupedLocations(groupLocationsByArea(activeProcessingData.locations));
      setOcrPending(activeProcessingData.ocrPending);

      // Show notification for new locations
      if (newCount > currentCount) {
        setNewLocationsCount(newCount - currentCount);
        // Clear the notification after 3 seconds
        setTimeout(() => setNewLocationsCount(0), 3000);
      }

      // Also update sessionStorage so it persists on refresh
      const stored = sessionStorage.getItem('nicerec-results');
      if (stored) {
        try {
          const parsed = JSON.parse(stored) as Results;
          sessionStorage.setItem('nicerec-results', JSON.stringify({
            ...parsed,
            locations: activeProcessingData.locations,
            primaryLocation: activeProcessingData.primaryLocation || parsed.primaryLocation,
            ocrPending: activeProcessingData.ocrPending,
          }));
        } catch (e) {
          console.error('Error updating sessionStorage:', e);
        }
      }
    }
  }, [activeProcessingData, results?.locations.length, ocrPending]);

  const openInMaps = (location: Location) => {
    // Build search query with name + address/area for context
    let searchQuery = location.name;
    if (location.address) {
      searchQuery = `${location.name}, ${location.address}`;
    } else {
      if (location.area && !location.name.toLowerCase().includes(location.area.toLowerCase())) {
        searchQuery = `${searchQuery}, ${location.area}`;
      }
      if (results?.primaryLocation && !searchQuery.toLowerCase().includes(results.primaryLocation.toLowerCase())) {
        searchQuery = `${searchQuery}, ${results.primaryLocation}`;
      }
    }

    // If we have a placeId, add it for exact match (works on both desktop & mobile)
    if (location.placeId) {
      const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(searchQuery)}&query_place_id=${location.placeId}`;
      window.open(url, '_blank');
      return;
    }

    // Text search fallback — more reliable than coordinates which can be inaccurate
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(searchQuery)}`;
    window.open(url, '_blank');
  };

  const openVideoAtTimestamp = (e: React.MouseEvent, timestampSeconds: number) => {
    e.stopPropagation(); // Prevent opening maps
    if (!results) return;

    // Extract video ID from YouTube URL
    const videoIdMatch = results.youtubeUrl.match(/(?:v=|\/)([\w-]{11})(?:\?|&|$)/);
    if (videoIdMatch) {
      const videoId = videoIdMatch[1];
      const url = `https://www.youtube.com/watch?v=${videoId}&t=${timestampSeconds}s`;
      window.open(url, '_blank');
    }
  };

  const handleNewVideo = () => {
    sessionStorage.removeItem('nicerec-results');
    router.push('/');
  };

  const handleFeedbackSubmit = async () => {
    if (!feedbackMessage.trim()) return;

    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: feedbackMessage,
          email: feedbackEmail || user?.email,
          userId: user?.uid,
          page: 'results',
        }),
      });

      if (response.ok) {
        setFeedbackSent(true);
        setTimeout(() => {
          setShowFeedback(false);
          setFeedbackMessage('');
          setFeedbackEmail('');
          setFeedbackSent(false);
        }, 2000);
      }
    } catch (error) {
      console.error('Failed to save feedback:', error);
    }
  };

  const handleSave = async () => {
    if (!user) {
      setShowAuthPrompt(true);
      return;
    }

    if (!results) return;

    setSaving(true);
    try {
      await saveList({
        youtubeUrl: results.youtubeUrl,
        videoTitle: results.videoTitle,
        locations: results.locations,
        primaryLocation: results.primaryLocation,
        userId: user.uid,
      });
      setSaved(true);
    } catch (error) {
      console.error('Error saving list:', error);
      alert('Failed to save list. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const formatListForExport = () => {
    if (!results) return '';

    // Group by area
    const nonBroadLocations = results.locations.filter(loc => !isBroadLocation(loc));
    const grouped = groupLocationsByArea(nonBroadLocations);
    const sortedAreas = Object.keys(grouped).sort((a, b) => {
      if (a === 'Other Locations') return 1;
      if (b === 'Other Locations') return -1;
      const aEarliest = grouped[a].find(l => l.timestampSeconds !== undefined)?.timestampSeconds ?? Infinity;
      const bEarliest = grouped[b].find(l => l.timestampSeconds !== undefined)?.timestampSeconds ?? Infinity;
      if (aEarliest !== bEarliest) return aEarliest - bEarliest;
      return a.localeCompare(b);
    });

    // Admin format: categories, timestamps, notes, no blank lines between areas, no footer
    if (isAdmin) {
      let text = `${results.videoTitle}\n`;
      if (results.primaryLocation) text += `${results.primaryLocation}\n`;

      for (const area of sortedAreas) {
        text += `${area}\n`;
        for (const loc of grouped[area]) {
          text += `  - ${loc.name}`;
          if (loc.category) text += ` (${loc.category})`;
          if (loc.timestamp) text += ` [${loc.timestamp}]`;
          text += `\n`;
          if (loc.notes) text += `    ${loc.notes}\n`;
        }
      }

      return text.trimEnd();
    }

    // Default format for all other users
    let text = `${results.videoTitle}\n`;
    if (results.primaryLocation) {
      text += `${results.primaryLocation}\n`;
    }
    text += `\n`;

    for (const area of sortedAreas) {
      text += `${area}\n`;
      for (const loc of grouped[area]) {
        text += `  - ${loc.name}`;
        if (loc.category) text += ` (${loc.category})`;
        text += `\n`;
        if (loc.notes) text += `    ${loc.notes}\n`;
      }
      text += `\n`;
    }

    text += `Source: ${results.youtubeUrl}\n`;
    text += `Exported from NiceRec.app`;

    return text;
  };

  const handleCopyToClipboard = async () => {
    const text = formatListForExport();
    try {
      await navigator.clipboard.writeText(text);
      trackExport('clipboard');
      setExportSuccess(true);
      setShowExportMenu(false);
      setTimeout(() => setExportSuccess(false), 2000);
    } catch (error) {
      console.error('Failed to copy:', error);
    }
  };

  const handleDownloadCSV = () => {
    if (!results) return;

    const nonBroadLocations = results.locations.filter(loc => !isBroadLocation(loc));
    const headers = ['Name', 'Category', 'Area', 'Description', 'Address', 'Google Maps Link'];
    const rows = nonBroadLocations.map(loc => {
      // Build Google Maps search URL
      let mapsQuery = loc.name;
      if (loc.area) mapsQuery += `, ${loc.area}`;
      if (results.primaryLocation) mapsQuery += `, ${results.primaryLocation}`;
      const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`;

      return [
        loc.name,
        loc.category || '',
        loc.area || '',
        loc.notes || '',
        loc.address || '',
        mapsUrl
      ];
    });

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;

    // Create a clean, traveler-friendly filename
    // Use primaryLocation if available, otherwise extract from title
    let filename = 'NiceRec Travel Spots';
    if (results.primaryLocation) {
      // Clean up the primary location (e.g., "Tokyo, Japan" -> "Tokyo Japan")
      filename = results.primaryLocation.replace(/[,]/g, '').trim();
    } else {
      // Try to extract a location from the title (first few words, cleaned up)
      const cleanTitle = results.videoTitle
        .replace(/[^\w\s]/g, ' ')  // Replace special chars with spaces
        .replace(/\s+/g, ' ')       // Collapse multiple spaces
        .trim()
        .split(' ')
        .slice(0, 4)                // Take first 4 words
        .join(' ');
      if (cleanTitle.length > 3) {
        filename = cleanTitle;
      }
    }

    // Remove any remaining problematic characters for filenames
    filename = filename.replace(/[<>:"/\\|?*]/g, '').trim();
    link.download = `${filename} Locations.csv`;

    link.click();
    URL.revokeObjectURL(url);
    trackExport('csv');
    setShowExportMenu(false);
  };

  if (!results) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="w-[26px] h-[26px] border-[3px] border-[#1A1A1A] border-t-transparent rounded-full animate-spin" />
      </main>
    );
  }

  const areaKeys = Object.keys(groupedLocations);
  const sortedAreaKeys = areaKeys.sort((a, b) => {
    // "Other Locations" always at the end
    if (a === 'Other Locations') return 1;
    if (b === 'Other Locations') return -1;

    // Sort by earliest timestamp in each area (chronological order in video)
    const aLocs = groupedLocations[a];
    const bLocs = groupedLocations[b];
    const aEarliest = aLocs.find(l => l.timestampSeconds !== undefined)?.timestampSeconds ?? Infinity;
    const bEarliest = bLocs.find(l => l.timestampSeconds !== undefined)?.timestampSeconds ?? Infinity;

    if (aEarliest !== bEarliest) {
      return aEarliest - bEarliest;
    }
    // Fallback to alphabetical if same timestamp
    return a.localeCompare(b);
  });

  // Count total filtered locations (excluding broad ones like countries)
  const filteredLocationCount = Object.values(groupedLocations).reduce(
    (sum, locs) => sum + locs.length, 0
  );

  return (
    <main className="min-h-screen bg-white">
      {/* Auth Prompt Modal */}
      {showAuthPrompt && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
          <div className="bg-white rounded-2xl p-[26px] max-w-[360px] w-full">
            <h2 className="text-[21px] font-semibold text-[#1A1A1A] mb-[10px]">
              Create an account to save
            </h2>
            <p className="text-[14px] text-[#6B7280] mb-[26px]">
              Sign up to save your lists and access them from any device.
            </p>
            <div className="space-y-[10px]">
              <button
                onClick={() => router.push('/login?mode=signup&redirect=/results')}
                className="w-full py-[14px] bg-[#1A1A1A] text-white text-[14px] font-medium rounded-xl hover:bg-[#2D2D2D] transition-colors"
              >
                Create Account
              </button>
              <button
                onClick={() => setShowAuthPrompt(false)}
                className="w-full py-[14px] text-[#6B7280] text-[14px] font-medium hover:text-[#1A1A1A] transition-colors"
              >
                Maybe Later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feedback Modal */}
      {showFeedback && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
          <div className="bg-white rounded-2xl p-[26px] max-w-[400px] w-full">
            <div className="flex items-center justify-between mb-[16px]">
              <h2 className="text-[18px] font-semibold text-[#1A1A1A]">
                Send Feedback
              </h2>
              <button
                onClick={() => setShowFeedback(false)}
                className="text-[#9CA3AF] hover:text-[#6B7280] transition-colors"
              >
                <svg className="w-[20px] h-[20px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            {feedbackSent ? (
              <div className="text-center py-[20px]">
                <div className="w-[48px] h-[48px] bg-[#ECFDF5] rounded-full flex items-center justify-center mx-auto mb-[12px]">
                  <svg className="w-[24px] h-[24px] text-[#059669]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <p className="text-[14px] text-[#6B7280]">Thank you for your feedback!</p>
              </div>
            ) : (
              <>
                <input
                  type="email"
                  value={feedbackEmail}
                  onChange={(e) => setFeedbackEmail(e.target.value)}
                  placeholder="Email (optional, only if you want a reply)"
                  className="w-full p-[14px] text-[14px] border border-[#E8E8E8] rounded-xl focus:outline-none focus:border-[#1A1A1A] transition-colors mb-[10px]"
                />
                <textarea
                  value={feedbackMessage}
                  onChange={(e) => setFeedbackMessage(e.target.value)}
                  placeholder="Share your thoughts, suggestions, or report any issues..."
                  className="w-full h-[120px] p-[14px] text-[14px] border border-[#E8E8E8] rounded-xl resize-none focus:outline-none focus:border-[#1A1A1A] transition-colors"
                />
                <button
                  onClick={handleFeedbackSubmit}
                  disabled={!feedbackMessage.trim()}
                  className="w-full mt-[12px] py-[12px] bg-[#1A1A1A] text-white text-[14px] font-medium rounded-xl hover:bg-[#2D2D2D] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Send Feedback
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 bg-white/80 backdrop-blur-md border-b border-[#E8E8E8] z-10">
        <div className="max-w-[680px] mx-auto px-[26px] py-[16px]">
          {/* Row 1: Video Title with Flag */}
          <div className="flex items-center gap-[10px] mb-[12px]">
            <span className="text-[24px]">{getCountryFlag(results.primaryLocation)}</span>
            <div className="flex-1 min-w-0">
              <a
                href={results.youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[18px] font-semibold text-[#1A1A1A] leading-tight hover:text-[#DC2626] transition-colors"
              >
                {results.videoTitle}
              </a>
              {results.primaryLocation && (
                <p className="text-[13px] text-[#6B7280] mt-[2px]">{results.primaryLocation}</p>
              )}
            </div>
          </div>

          {/* Row 2: Action Buttons */}
          <div className="flex items-center gap-[10px] flex-wrap">
            {/* Export Button */}
            <div className="relative" ref={exportMenuRef}>
              <button
                onClick={() => setShowExportMenu(!showExportMenu)}
                className={`
                  px-[14px] py-[10px]
                  text-[13px] font-medium
                  rounded-lg
                  transition-all duration-150
                  flex items-center gap-[6px]
                  ${exportSuccess
                    ? 'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]'
                    : 'bg-[#FAF9F6] text-[#6B7280] border border-[#E8E8E8] hover:border-[#D1D5DB]'
                  }
                `}
              >
                {exportSuccess ? (
                  <svg className="w-[14px] h-[14px]" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                  </svg>
                ) : (
                  <svg className="w-[14px] h-[14px]" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" />
                  </svg>
                )}
                {exportSuccess ? 'Copied!' : 'Export'}
              </button>

              {/* Export Dropdown */}
              {showExportMenu && (
                <div className="absolute left-0 mt-[8px] w-[180px] bg-white rounded-xl border border-[#E8E8E8] shadow-lg z-50 overflow-hidden">
                  <button
                    onClick={handleCopyToClipboard}
                    className="w-full px-[16px] py-[12px] text-left text-[14px] text-[#1A1A1A] hover:bg-[#FAF9F6] transition-colors flex items-center gap-[10px]"
                  >
                    <svg className="w-[16px] h-[16px] text-[#6B7280]" viewBox="0 0 20 20" fill="currentColor">
                      <path d="M8 3a1 1 0 011-1h2a1 1 0 110 2H9a1 1 0 01-1-1z" />
                      <path d="M6 3a2 2 0 00-2 2v11a2 2 0 002 2h8a2 2 0 002-2V5a2 2 0 00-2-2 3 3 0 01-3 3H9a3 3 0 01-3-3z" />
                    </svg>
                    Copy to Clipboard
                  </button>
                  <button
                    onClick={handleDownloadCSV}
                    className="w-full px-[16px] py-[12px] text-left text-[14px] text-[#1A1A1A] hover:bg-[#FAF9F6] transition-colors flex items-center gap-[10px]"
                  >
                    <svg className="w-[16px] h-[16px] text-[#6B7280]" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" />
                    </svg>
                    Download CSV
                  </button>
                </div>
              )}
            </div>

            {/* Saved Indicator */}
            {saved && (
              <div className="px-[14px] py-[10px] text-[13px] font-medium rounded-lg bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0] flex items-center gap-[6px]">
                <svg className="w-[14px] h-[14px]" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                </svg>
                Saved
              </div>
            )}

            {/* My Saved Lists Button */}
            <button
              onClick={() => user ? router.push('/saved') : router.push('/login?mode=signup&redirect=/saved')}
              className="
                px-[14px] py-[10px]
                text-[13px] font-medium
                rounded-lg
                transition-all duration-150
                flex items-center gap-[6px]
                bg-[#FAF9F6] text-[#6B7280] border border-[#E8E8E8] hover:border-[#D1D5DB]
              "
            >
              <svg className="w-[14px] h-[14px]" viewBox="0 0 20 20" fill="currentColor">
                <path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z" />
              </svg>
              My Lists
            </button>

            {/* Give Feedback Button */}
            <button
              onClick={() => setShowFeedback(true)}
              className="
                px-[14px] py-[10px]
                text-[13px] font-medium
                rounded-lg
                transition-all duration-150
                flex items-center gap-[6px]
                bg-[#FAF9F6] text-[#6B7280] border border-[#E8E8E8] hover:border-[#D1D5DB]
              "
            >
              <svg className="w-[14px] h-[14px]" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M18 10c0 3.866-3.582 7-8 7a8.841 8.841 0 01-4.083-.98L2 17l1.338-3.123C2.493 12.767 2 11.434 2 10c0-3.866 3.582-7 8-7s8 3.134 8 7zM7 9H5v2h2V9zm8 0h-2v2h2V9zM9 9h2v2H9V9z" clipRule="evenodd" />
              </svg>
              Feedback
            </button>

            {/* Spacer to push New Video to the right */}
            <div className="flex-1" />

            <button
              onClick={handleNewVideo}
              className="
                px-[14px] py-[10px]
                text-[13px] font-medium
                bg-[#1A1A1A] text-white
                rounded-lg
                hover:bg-[#2D2D2D]
                active:scale-[0.98]
                transition-all duration-150
              "
            >
              New Video
            </button>
          </div>
        </div>
      </header>

      {/* Results */}
      <div className="max-w-[680px] mx-auto px-[26px] py-[26px]">
        {/* Stats and OCR Status */}
        <div className="mb-[16px] flex items-center gap-[10px] flex-wrap">
          <div className="px-[16px] py-[6px] bg-[#F5F2E8] rounded-full">
            <span className="text-[13px] font-medium text-[#8B7355]">
              {filteredLocationCount} locations
            </span>
          </div>

          {/* OCR Scanning Indicator */}
          {ocrPending && (
            <div className="px-[16px] py-[6px] bg-[#EFF6FF] rounded-full flex items-center gap-[8px]">
              <div className="w-[12px] h-[12px] border-2 border-[#3B82F6] border-t-transparent rounded-full animate-spin" />
              <span className="text-[13px] font-medium text-[#3B82F6]">
                Adding more locations... check back in a min
              </span>
            </div>
          )}

          {/* New Locations Notification */}
          {newLocationsCount > 0 && (
            <div className="px-[16px] py-[6px] bg-[#ECFDF5] rounded-full animate-pulse">
              <span className="text-[13px] font-medium text-[#059669]">
                +{newLocationsCount} new location{newLocationsCount > 1 ? 's' : ''} found!
              </span>
            </div>
          )}

          {/* Debug Toggle - Admin only */}
          {isAdmin && results.debug && (
            <button
              onClick={() => setShowDebug(!showDebug)}
              className="px-[16px] py-[6px] bg-[#FEF3C7] rounded-full text-[13px] font-medium text-[#D97706]"
            >
              {showDebug ? 'Hide Debug' : 'Debug Info'}
            </button>
          )}

        </div>

        {/* DEBUG PANEL - Admin only, copyable text */}
        {isAdmin && showDebug && results && results.debug && (() => {
          const d = results.debug;
          const lines: string[] = [];
          lines.push('=== NiceRec Debug ===');
          lines.push(`Video: ${results.videoTitle}`);
          lines.push(`URL: ${results.youtubeUrl}`);
          lines.push(`Locations displayed: ${filteredLocationCount}`);
          lines.push('');

          if (d.cached) {
            lines.push('--- FROM CACHE ---');
            lines.push(`Coverage Passes: ${d.coveragePasses ?? 'N/A'}`);
            lines.push(`Original Processing Time: ${d.originalProcessingTime ? `${d.originalProcessingTime.toFixed(1)}s` : 'N/A'}`);
          } else {
            // Tier 1
            lines.push('--- Tier 1: Description ---');
            lines.push(`Locations: ${d.tier1?.locationsFound ?? 'N/A'}`);
            lines.push(`Duration: ${d.tier1?.duration ?? 'N/A'}`);
            lines.push(`  YouTube API: ${d.tier1?.breakdown?.youtubeApiFetch ?? 'N/A'}`);
            lines.push(`  Gemini: ${d.tier1?.breakdown?.claudeExtraction ?? 'N/A'}`);
            lines.push(`Description: ${d.tier1?.descriptionLength?.toLocaleString() ?? 'N/A'} chars`);
            lines.push('');

            // Tier 2
            lines.push('--- Tier 2: OCR ---');
            lines.push(`Used: ${d.tier2?.used ? 'Yes' : 'No'}`);
            if (d.tier2?.used) {
              lines.push(`Timed Out: ${d.tier2?.ocrTimedOut ? 'YES' : 'No'}`);
              lines.push(`Locations: ${d.tier2?.locationsFound ?? 'N/A'}`);
              lines.push(`Duration: ${d.tier2?.duration ?? 'N/A'}`);
              lines.push(`  Fly Download: ${d.tier2?.breakdown?.ocrDownloadTime ?? (d.tier2?.ocrDownloadTimeMs ? (d.tier2.ocrDownloadTimeMs / 1000).toFixed(1) + 's' : 'N/A')}`);
              lines.push(`  OCR API Wait: ${d.tier2?.breakdown?.ocrApiWait ?? 'N/A'}`);
              lines.push(`  Gemini: ${d.tier2?.breakdown?.claudeExtraction ?? 'N/A'}`);
              lines.push(`OCR Text: ${d.tier2?.ocrTextLength?.toLocaleString() ?? '0'} chars`);

              // OCR Chunks
              const chunks = d.tier2?.ocrChunkDebug;
              if (chunks) {
                lines.push('');
                lines.push('--- OCR Chunks (Fly.io) ---');
                lines.push(`Total: ${chunks.totalTimeSeconds?.toFixed(1) ?? 'N/A'}s`);
                lines.push(`Chunks: ${chunks.successfulChunks ?? '?'}/${chunks.chunksProcessed ?? '?'} succeeded, ${chunks.timedOutChunks ?? 0} timed out`);
                if (chunks.chunkResults) {
                  for (const cr of chunks.chunkResults) {
                    lines.push(`  Chunk ${cr.chunk}: ${cr.time} ${cr.timedOut ? '(TIMED OUT)' : cr.success ? '(ok)' : '(failed)'}`);
                  }
                }
              }
            }
            lines.push('');

            // Tier 3
            lines.push('--- Tier 3: Captions ---');
            lines.push(`Used: ${d.tier3?.used ? 'Yes' : 'No'}${d.tier3?.skippedForGapFilling ? ' (skipped - gap filling)' : ''}`);
            if (d.tier3?.used) {
              lines.push(`Locations: ${d.tier3?.locationsFound ?? 'N/A'}`);
              lines.push(`Duration: ${d.tier3?.duration ?? 'N/A'}`);
              lines.push(`  Supadata API: ${d.tier3?.breakdown?.supadataApiWait ?? 'N/A'}`);
              lines.push(`  Gemini: ${d.tier3?.breakdown?.claudeExtraction ?? 'N/A'}`);
              lines.push(`Caption Text: ${d.tier3?.supadataTextLength?.toLocaleString() ?? '0'} chars`);
            }
            lines.push('');

            // Other
            lines.push('--- Other ---');
            lines.push(`Google Places: ${d.other?.googlePlacesVerification ?? 'N/A'}`);
            lines.push(`Geocoding: ${d.other?.geocoding ?? 'N/A'}`);
            lines.push(`Cache Save: ${d.other?.cacheSave ?? 'N/A'}`);
            lines.push('');

            // Total
            lines.push('--- Total ---');
            lines.push(`Duration: ${d.total?.duration ?? 'N/A'}`);
            lines.push(`Locations: ${d.total?.totalLocations ?? results.locations.length}`);
            lines.push(`Coverage: ${d.total?.coveragePasses ?? d.coveragePasses ?? 'N/A'} pass(es)`);
            lines.push(`Gap Filling: ${d.total?.isGapFilling ? 'Yes' : 'No'}`);
            lines.push(`Had Cache: ${d.total?.hadCachedResult ? 'Yes' : 'No'}`);
            if (d.total?.videoDurationSeconds) {
              lines.push(`Video Duration: ${Math.floor(d.total.videoDurationSeconds / 60)}m${Math.floor(d.total.videoDurationSeconds % 60)}s`);
            }
            if (d.total?.filterPipeline) {
              lines.push(`Filter Pipeline: ${d.total.filterPipeline}`);
            }
            if (d.total?.postGeocodePipeline) {
              lines.push(`Post-Geocode: ${d.total.postGeocodePipeline}`);
            }
          }

          // Gap Fill Debug
          if (d.gapFillDebug) {
            lines.push('');
            lines.push('--- Auto Gap-Fill ---');
            lines.push(`OCR Duration: ${(d.gapFillDebug.ocrDurationMs / 1000).toFixed(1)}s`);
            lines.push(`OCR Text: ${d.gapFillDebug.ocrTextLength?.toLocaleString() ?? '0'} chars`);
            lines.push(`Total Duration: ${(d.gapFillDebug.totalDurationMs / 1000).toFixed(1)}s`);
            lines.push(`New Locations: ${d.gapFillDebug.newLocationsFound}`);
            if (d.gapFillDebug.flyChunks?.chunkResults) {
              for (const cr of d.gapFillDebug.flyChunks.chunkResults) {
                lines.push(`  Chunk ${cr.chunk}: ${cr.time} ${cr.timedOut ? '(TIMED OUT)' : cr.success ? '(ok)' : '(failed)'}`);
              }
            }
          }

          // OCR Debug History (from cache)
          if (d.ocrDebugRuns && d.ocrDebugRuns.length > 0) {
            lines.push('');
            lines.push('--- OCR Run History ---');
            for (const run of d.ocrDebugRuns) {
              const dlTime = run.ocrDownloadTimeMs ? ` | dl:${(run.ocrDownloadTimeMs / 1000).toFixed(1)}s` : '';
              lines.push(`Run #${run.runNumber}: ${run.ocrTimedOut ? 'TIMED OUT' : 'OK'} | ${(run.ocrApiDurationMs / 1000).toFixed(1)}s${dlTime} | ${run.ocrTextLength.toLocaleString()} chars | ${run.locationsExtracted} extracted -> ${run.locationsAfterGeocode} after geocode | ${run.timestamp}`);
              if (run.flyChunkDebug?.chunkResults) {
                const chunkResults = run.flyChunkDebug.chunkResults as OcrChunkResult[];
                for (const cr of chunkResults) {
                  lines.push(`    Chunk ${cr.chunk}: ${cr.time} ${cr.timedOut ? '(TIMED OUT)' : cr.success ? '(ok)' : '(failed)'}`);
                }
              }
            }
          }

          // Source breakdown
          lines.push('');
          lines.push('--- Source Breakdown ---');
          const sources = { description: 0, ocr: 0, captions: 0, unknown: 0 };
          for (const loc of results.locations) {
            const src = ((loc as unknown as Record<string, unknown>).source as string || 'unknown') as keyof typeof sources;
            if (src in sources) sources[src]++;
            else sources.unknown++;
          }
          lines.push(`Description: ${sources.description}`);
          lines.push(`OCR: ${sources.ocr}`);
          lines.push(`Captions: ${sources.captions}`);
          if (sources.unknown > 0) lines.push(`Unknown: ${sources.unknown}`);

          const debugText = lines.join('\n');

          const handleCopyDebug = async () => {
            try {
              await navigator.clipboard.writeText(debugText);
              setDebugCopied(true);
              setTimeout(() => setDebugCopied(false), 2000);
            } catch (e) {
              console.error('Failed to copy debug:', e);
            }
          };

          return (
            <div className="mb-[20px] p-[16px] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl">
              <div className="flex items-center justify-between mb-[12px]">
                <h3 className="text-[14px] font-semibold text-[#D97706]">Debug Info</h3>
                <div className="flex items-center gap-[8px]">
                  <button
                    onClick={handleCopyDebug}
                    className={`px-[12px] py-[4px] rounded-lg text-[12px] font-medium transition-colors ${
                      debugCopied
                        ? 'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]'
                        : 'bg-white text-[#D97706] border border-[#FDE68A] hover:bg-[#FEF3C7]'
                    }`}
                  >
                    {debugCopied ? 'Copied!' : 'Copy Debug'}
                  </button>
                  <button
                    onClick={() => setShowDebug(false)}
                    className="text-[12px] text-[#D97706] hover:text-[#B45309]"
                  >
                    Hide
                  </button>
                </div>
              </div>
              <pre className="text-[11px] text-[#6B7280] font-mono whitespace-pre-wrap bg-white p-[12px] rounded-lg border border-[#FDE68A] max-h-[400px] overflow-y-auto">
                {debugText}
              </pre>
            </div>
          );
        })()}

        {/* Area Filters */}
        {(() => {
          // Use groupedLocations keys which have computed areas (from address extraction)
          // Filter out "Other Locations" as it's a catch-all, not a real area
          const uniqueAreas = Object.keys(groupedLocations).filter(area => area !== 'Other Locations');

          if (uniqueAreas.length > 1) {
            return (
              <div className="mb-[12px] flex gap-[8px] overflow-x-auto pb-[4px] -mx-[26px] px-[26px] scrollbar-hide">
                <button
                  onClick={() => setActiveAreaFilter('all')}
                  className={`
                    flex items-center gap-[6px] px-[14px] py-[8px] rounded-full
                    text-[13px] font-medium whitespace-nowrap
                    transition-all duration-150
                    ${activeAreaFilter === 'all'
                      ? 'bg-[#8B7355] text-white'
                      : 'bg-[#F5F2E8] text-[#8B7355] border border-[#E8DFD0] hover:border-[#D4C4A8]'
                    }
                  `}
                >
                  <span>🗺️</span>
                  <span>All Areas</span>
                </button>
                {uniqueAreas.sort().map((area) => {
                  const areaCount = groupedLocations[area]?.length || 0;
                  const flag = getCountryFlag(results.primaryLocation);
                  return (
                    <button
                      key={area}
                      onClick={() => setActiveAreaFilter(area)}
                      className={`
                        flex items-center gap-[6px] px-[14px] py-[8px] rounded-full
                        text-[13px] font-medium whitespace-nowrap
                        transition-all duration-150
                        ${activeAreaFilter === area
                          ? 'bg-[#8B7355] text-white'
                          : 'bg-[#F5F2E8] text-[#8B7355] border border-[#E8DFD0] hover:border-[#D4C4A8]'
                        }
                      `}
                    >
                      <span>{flag}</span>
                      <span>{area}</span>
                      <span className={`
                        px-[6px] py-[1px] rounded-full text-[11px]
                        ${activeAreaFilter === area
                          ? 'bg-white/20 text-white'
                          : 'bg-[#E8DFD0] text-[#8B7355]'
                        }
                      `}>
                        {areaCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          }
          return null;
        })()}

        {/* Category Filters */}
        <div className="mb-[26px] flex gap-[8px] overflow-x-auto pb-[4px] -mx-[26px] px-[26px] scrollbar-hide">
          {categoryFilters.map((filter) => {
            // Get all non-broad locations for counting, filtered by area if selected
            const nonBroadLocations = results.locations.filter(loc => !isBroadLocation(loc));
            // Use groupedLocations to get locations by area (since loc.area isn't stored)
            const areaFilteredLocations = activeAreaFilter === 'all'
              ? nonBroadLocations
              : groupedLocations[activeAreaFilter] || [];
            const count = filter.id === 'all'
              ? areaFilteredLocations.length
              : areaFilteredLocations.filter(loc => matchesCategory(loc, filter.id)).length;

            if (count === 0 && filter.id !== 'all') return null;

            return (
              <button
                key={filter.id}
                onClick={() => setActiveFilter(filter.id)}
                className={`
                  flex items-center gap-[6px] px-[14px] py-[8px] rounded-full
                  text-[13px] font-medium whitespace-nowrap
                  transition-all duration-150
                  ${activeFilter === filter.id
                    ? 'bg-[#1A1A1A] text-white'
                    : 'bg-[#FAF9F6] text-[#6B7280] border border-[#E8E8E8] hover:border-[#D1D5DB]'
                  }
                `}
              >
                <span>{filter.icon}</span>
                <span>{filter.label}</span>
                <span className={`
                  px-[6px] py-[1px] rounded-full text-[11px]
                  ${activeFilter === filter.id
                    ? 'bg-white/20 text-white'
                    : 'bg-[#E8E8E8] text-[#6B7280]'
                  }
                `}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Grouped Locations */}
        <div className="space-y-[42px]">
          {sortedAreaKeys.map((area) => {
            // Skip this area group if area filter is active and doesn't match
            if (activeAreaFilter !== 'all' && area !== activeAreaFilter) {
              return null;
            }

            // Filter locations in this area by category only (area already filtered above)
            const filteredLocations = groupedLocations[area].filter(loc => {
              // Category filter
              return matchesCategory(loc, activeFilter);
            });

            // Skip areas with no matching locations
            if (filteredLocations.length === 0) return null;

            // Build full area display: "Bangkok, Thailand" or just "Other Locations"
            // Only append country (not city) to avoid "Bangkok, Chiang Mai, Thailand"
            const country = getCountryFromLocation(results.primaryLocation);
            const fullAreaDisplay = area === 'Other Locations'
              ? area
              : country
                ? `${area}, ${country}`
                : area;

            return (
            <section key={area}>
              {/* Area Header */}
              <div className="flex items-center gap-[10px] mb-[16px]">
                <div className="w-[26px] h-[26px] rounded-lg bg-[#F5F2E8] flex items-center justify-center">
                  <span className="text-[14px]">{area === 'Other Locations' ? '📍' : getCountryFlag(results.primaryLocation)}</span>
                </div>
                <h2 className="text-[16px] font-semibold text-[#1A1A1A]">{fullAreaDisplay}</h2>
                <span className="text-[13px] text-[#9CA3AF]">
                  {filteredLocations.length}
                </span>
              </div>

              {/* Locations in this area */}
              <div className="space-y-[10px]">
                {filteredLocations.map((location, index) => {
                  const style = getCategoryStyle(location.category);
                  return (
                  <div
                    key={`${location.name}-${index}`}
                    onClick={() => openInMaps(location)}
                    className={`
                      group
                      ${style.bg} rounded-xl p-[16px]
                      border border-transparent
                      ${style.border} hover:shadow-sm
                      transition-all duration-150
                      cursor-pointer
                    `}
                  >
                    <div className="flex items-start gap-[16px]">
                      {/* Icon */}
                      <div className={`w-[42px] h-[42px] rounded-xl ${style.iconBg} border flex items-center justify-center flex-shrink-0`}>
                        <span className="text-[21px]">
                          {style.icon}
                        </span>
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-[10px]">
                          <h3 className="text-[16px] font-medium text-[#1A1A1A] leading-tight">
                            {location.name}
                          </h3>
                          <span className="
                            text-[10px] font-medium uppercase tracking-wider
                            px-[10px] py-[4px]
                            bg-white rounded-full
                            text-[#6B7280]
                            border border-[#E8E8E8]
                            flex-shrink-0
                          ">
                            {location.category}
                          </span>
                        </div>
                        {location.notes && (
                          <p className="text-[14px] text-[#6B7280] mt-[6px] leading-relaxed">
                            {removeTrailingPeriod(location.notes)}
                          </p>
                        )}
                        {location.address && (
                          <p className="text-[12px] text-[#9CA3AF] mt-[10px] truncate flex items-center gap-[6px]">
                            <svg className="w-[12px] h-[12px] flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
                              <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                            </svg>
                            {location.address}
                          </p>
                        )}
                        {location.timestamp && location.timestampSeconds !== undefined && location.timestampSeconds >= 45 && (
                          <button
                            onClick={(e) => openVideoAtTimestamp(e, location.timestampSeconds!)}
                            className="
                              mt-[10px]
                              inline-flex items-center gap-[6px]
                              px-[10px] py-[4px]
                              bg-[#FEF2F2] rounded-full
                              border border-[#FECACA]
                              text-[12px] font-medium text-[#DC2626]
                              hover:bg-[#FEE2E2] hover:border-[#FCA5A5]
                              transition-all duration-150
                            "
                          >
                            <svg className="w-[12px] h-[12px]" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0-3.897.266-4.356 2.62-4.385 8.816.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0 3.897-.266 4.356-2.62 4.385-8.816-.029-6.185-.484-8.549-4.385-8.816zm-10.615 12.816v-8l8 3.993-8 4.007z"/>
                            </svg>
                            {location.timestamp}
                          </button>
                        )}
                      </div>

                      {/* Arrow */}
                      <svg
                        className="w-[16px] h-[16px] text-[#D1D5DB] group-hover:text-[#6B7280] transition-colors flex-shrink-0 mt-[4px]"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                      </svg>
                    </div>
                  </div>
                  );
                })}
              </div>
            </section>
            );
          })}
        </div>

      </div>
    </main>
  );
}
