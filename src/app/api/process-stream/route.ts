import { NextRequest } from 'next/server';
import { getVideoInfo, getGeminiOCR, getSupadataTranscript, extractVideoId, OcrTextWithTimestamp } from '@/lib/youtube-service';
import { extractLocations, ExtractionSource } from '@/lib/gemini-text-service';
import { geocodeLocations, countSpecificVenues } from '@/lib/google-maps-service';
import { getCachedResult, saveResult, incrementProcessCount, saveActiveProcessing, deleteActiveProcessing } from '@/lib/cache-service';
import { Location } from '@/lib/types';

// Allow up to 120s for processing (initial ~50s + gap-fill ~60s)
export const maxDuration = 120;

// Normalize primaryLocation for regions that should NOT have ", China" suffix
function normalizePrimaryLocation(location: string | undefined): string | undefined {
  if (!location) return location;
  const standaloneRegions: Record<string, string> = {
    'hong kong, china': 'Hong Kong',
    'macau, china': 'Macau',
    'macao, china': 'Macau',
  };
  const lower = location.toLowerCase().trim();
  return standaloneRegions[lower] || location;
}

// Format OCR segments as a structured list for better extraction
// Instead of "Hotel East Taipei 7 Eleven Koti Koti U R LIVING" (ambiguous boundaries),
// produces "- Hotel East Taipei (0:38)\n- 7 Eleven (0:41)\n- Koti Koti (5:48)\n- U R LIVING (6:52)"
function formatOcrSegments(timestamps: OcrTextWithTimestamp[]): string {
  if (!timestamps || timestamps.length === 0) return '';
  // Sort by timestamp, then format each as a clear list item
  const sorted = [...timestamps].sort((a, b) => (a.timestampSeconds ?? 9999) - (b.timestampSeconds ?? 9999));
  return sorted.map(t => {
    const timeStr = t.timestampFormatted ? ` (${t.timestampFormatted})` : '';
    return `- ${t.text}${timeStr}`;
  }).join('\n');
}

// Merge two OCR timestamp arrays, deduplicating by text (case-insensitive)
function mergeOcrTimestamps(a: OcrTextWithTimestamp[], b: OcrTextWithTimestamp[]): OcrTextWithTimestamp[] {
  const seen = new Set<string>();
  const merged: OcrTextWithTimestamp[] = [];
  for (const t of [...a, ...b]) {
    const key = t.text.toLowerCase().trim();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(t);
    }
  }
  return merged;
}

function isTravelVideo(title: string, description: string): boolean {
  const travelKeywords = [
    'travel', 'trip', 'visit', 'tour', 'guide', 'explor', 'adventure', 'journey', 'vacation', 'holiday',
    'food', 'restaurant', 'cafe', 'eat', 'dining', 'cuisine', 'foodie', 'street food', 'best places to eat',
    'city', 'country', 'destination', 'place', 'where to', 'things to do', 'what to do',
    'hours in', 'days in', 'week in', 'layover', 'neighbourhood', 'neighborhood',
    'attraction', 'sight', 'landmark', 'museum', 'temple', 'beach', 'mountain', 'hotel', 'stay',
    'vlog', 'recommend', 'hidden gem', 'must visit', 'bucket list', 'walking', 'wander'
  ];

  const combined = `${title} ${description}`.toLowerCase();
  return travelKeywords.some(keyword => combined.includes(keyword.toLowerCase()));
}

// Japanese/English name mappings for common restaurant chains
// Maps Japanese names to their romanized equivalents
const CHAIN_NAME_MAPPINGS: Record<string, string[]> = {
  'gyukaku': ['牛角', 'gyu-kaku', 'gyukaku', 'gyu kaku'],
  'yoshinoya': ['吉野家', 'yoshinoya'],
  'sukiya': ['すき家', 'sukiya'],
  'matsuya': ['松屋', 'matsuya'],
  'coco': ['coco壱番屋', 'coco ichibanya', 'cocoichi'],
  'mos': ['モスバーガー', 'mos burger'],
  'starbucks': ['スターバックス', 'starbucks'],
  'komeda': ['コメダ珈琲', 'komeda', "komeda's coffee"],
  'doutor': ['ドトール', 'doutor'],
  'tully': ['タリーズ', "tully's", 'tullys'],
  'familymart': ['ファミリーマート', 'familymart', 'family mart'],
  'lawson': ['ローソン', 'lawson'],
  'seveneleven': ['セブンイレブン', '7-eleven', 'seven eleven'],
  'donki': ['ドン・キホーテ', 'don quijote', 'donki', 'don-ki'],
  'uniqlo': ['ユニクロ', 'uniqlo'],
  'daiso': ['ダイソー', 'daiso'],
  'muji': ['無印良品', 'muji'],
  'tsutaya': ['蔦屋書店', 'tsutaya'],
  'torikizoku': ['鳥貴族', 'torikizoku'],
  'ichiran': ['一蘭', 'ichiran'],
  'ippudo': ['一風堂', 'ippudo'],
};

// Get normalized chain name if it matches any known chain
function getChainKey(name: string): string | null {
  const lower = name.toLowerCase().trim();
  for (const [key, variants] of Object.entries(CHAIN_NAME_MAPPINGS)) {
    for (const variant of variants) {
      if (lower.includes(variant.toLowerCase())) {
        return key;
      }
    }
  }
  return null;
}

// Check if two location names are similar (one contains the other, or share core words)
function isSimilarName(name1: string, name2: string): boolean {
  const n1 = normalizeForFilter(name1.toLowerCase().trim());
  const n2 = normalizeForFilter(name2.toLowerCase().trim());

  // Exact match
  if (n1 === n2) return true;

  // Check if both are the same chain (handles Japanese/English variants)
  const chain1 = getChainKey(n1);
  const chain2 = getChainKey(n2);
  if (chain1 && chain2 && chain1 === chain2) return true;

  // One contains the other (e.g., "Tichuca" and "Tichuca Rooftop Bar")
  if (n1.includes(n2) || n2.includes(n1)) return true;

  // Check if first significant word matches (skip common prefixes like "the", "cafe", etc.)
  const skipWords = ['the', 'a', 'an', 'cafe', 'restaurant', 'bar', 'hotel', 'rooftop'];
  const getFirstSignificantWord = (name: string) => {
    const words = name.split(/\s+/);
    for (const word of words) {
      if (word.length > 2 && !skipWords.includes(word)) {
        return word;
      }
    }
    return words[0];
  };

  const word1 = getFirstSignificantWord(n1);
  const word2 = getFirstSignificantWord(n2);

  // If first significant words match and are substantial (4+ chars), likely same place
  if (word1 === word2 && word1.length >= 4) return true;

  return false;
}

// Check if two addresses are similar (for deduplication)
function isSimilarAddress(addr1: string | undefined, addr2: string | undefined): boolean {
  if (!addr1 || !addr2) return false;

  // Normalize addresses for comparison
  const normalize = (addr: string) => {
    return addr
      .toLowerCase()
      .replace(/[〒,、。・\s-]/g, '') // Remove common separators
      .replace(/chome|丁目/gi, '') // Remove "chome" variants
      .trim();
  };

  const n1 = normalize(addr1);
  const n2 = normalize(addr2);

  // Exact match after normalization
  if (n1 === n2) return true;

  // One contains the other (for partial address matches)
  if (n1.length > 20 && n2.length > 20) {
    if (n1.includes(n2) || n2.includes(n1)) return true;
  }

  return false;
}

// Count unique locations (using same fuzzy matching as deduplication)
// Used for progress events to show accurate count before full dedup
function countUniqueLocations(locations: Location[]): number {
  const uniqueNames: string[] = [];
  for (const loc of locations) {
    const isDuplicate = uniqueNames.some(name => isSimilarName(name, loc.name));
    if (!isDuplicate) {
      uniqueNames.push(loc.name.toLowerCase());
    }
  }
  return uniqueNames.length;
}

// Deduplicate locations by name OR address (case-insensitive, with fuzzy matching)
// Simply keeps the FIRST occurrence - no merging to avoid duplicate entries
function deduplicateLocations(locations: Location[]): Location[] {
  const result: Location[] = [];

  for (const loc of locations) {
    // Find if there's already a similar location (by name, address, or placeId)
    const existingIndex = result.findIndex(existing =>
      isSimilarName(existing.name, loc.name) ||
      isSimilarAddress(existing.address, loc.address) ||
      (existing.placeId && loc.placeId && existing.placeId === loc.placeId)
    );

    if (existingIndex === -1) {
      // No similar location found, add it
      result.push(loc);
    } else {
      // Log when we skip a duplicate
      console.log(`Skipping duplicate: "${loc.name}" matches "${result[existingIndex].name}"`);
    }
  }
  return result;
}

// Filter out vague/irrelevant locations that aren't useful for travelers
function filterVagueLocations(locations: Location[]): Location[] {
  const vaguePatterns = [
    /^auto\s*dealer/i,
    /^car\s*dealer/i,
    /^parking/i,
    /^gas\s*station/i,
    /^atm/i,
    /^bank$/i,
    /^post\s*office/i,
    /^police/i,
    /^hospital$/i,
    /^clinic$/i,
    /^pharmacy$/i,
    /^laundry/i,
    /^dry\s*clean/i,
  ];

  // Patterns that indicate packaged products, not locations
  const productPatterns = [
    /brulee/i,          // Ice cream products like "Ohayo Brulee"
    /ice\s*cream$/i,    // Generic "ice cream" without store name
    /chocolate$/i,      // Just "chocolate"
    /candy$/i,
    /snack$/i,
    /drink$/i,
    /juice$/i,
    /milk$/i,
    /yogurt$/i,
    /cookie$/i,
    /chip$/i,
    /pocky/i,           // Snack brand
    /kitkat/i,          // Snack brand
    /meiji/i,           // Food brand (unless it's Meiji Shrine)
    /glico/i,           // Food brand
    /calbee/i,          // Snack brand
  ];

  // Train/metro station patterns - not useful travel recommendations
  const stationPatterns = [
    /\bstation$/i,              // "Yoyogi Station", "Shimo-Kitazawa Station"
    /\bstation\b.*\bfront\b/i,  // "Uehara Station Front Shopping Street..."
    /^.+\s+(eki|駅)$/i,         // Japanese station names
  ];

  return locations.filter(loc => {
    const name = loc.name.toLowerCase();

    // Filter out vague pattern matches
    if (vaguePatterns.some(pattern => pattern.test(name))) {
      console.log(`Filtered vague location: "${loc.name}"`);
      return false;
    }

    // Filter out train/metro stations (from any source)
    if (stationPatterns.some(pattern => pattern.test(name))) {
      console.log(`Filtered station: "${loc.name}"`);
      return false;
    }

    // Filter out product names (not locations)
    // But allow if it contains "store", "shop", "cafe", "restaurant"
    const isStore = /store|shop|cafe|restaurant|market|shrine|temple/i.test(name);
    if (!isStore && productPatterns.some(pattern => pattern.test(name))) {
      console.log(`Filtered product name: "${loc.name}"`);
      return false;
    }

    // Filter out locations with only generic addresses (just city/country)
    if (loc.address) {
      const addressParts = loc.address.split(',').map(p => p.trim());
      // If address has only 1-2 parts (e.g., "Tokyo, Japan"), it's too generic
      if (addressParts.length <= 2 && !loc.coordinates) {
        console.log(`Filtered incomplete geocode: "${loc.name}" - address: "${loc.address}"`);
        return false;
      }
    }

    return true;
  });
}

// Filter out locations that failed to geocode properly (no address or coordinates)
function filterInvalidGeocodes(locations: Location[]): Location[] {
  return locations.filter(loc => {
    // Must have either a proper address or coordinates
    const hasValidAddress = loc.address && loc.address.split(',').length >= 3;
    const hasCoordinates = loc.coordinates && loc.coordinates.lat && loc.coordinates.lng;

    if (!hasValidAddress && !hasCoordinates) {
      console.log(`Filtered invalid geocode: "${loc.name}" - no valid address or coordinates`);
      return false;
    }

    return true;
  });
}

// Filter out locations with timestamps exceeding video duration
function filterInvalidTimestamps(locations: Location[], videoDurationSeconds: number): Location[] {
  if (!videoDurationSeconds || videoDurationSeconds <= 0) return locations;

  return locations.filter(loc => {
    if (loc.timestampSeconds !== undefined && loc.timestampSeconds > videoDurationSeconds) {
      console.log(`Filtered invalid timestamp: "${loc.name}" at ${loc.timestampSeconds}s exceeds video duration ${videoDurationSeconds}s`);
      return false;
    }
    return true;
  });
}

// Normalize Unicode quotes/apostrophes and accented characters for reliable matching
function normalizeForFilter(str: string): string {
  return str
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')  // Remove diacritics (ō→o, é→e, etc.)
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")  // Smart single quotes → '
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036]/g, '"');  // Smart double quotes → "
}

// Chain stores/brands that commonly appear as background signage in travel videos
// These should be filtered from OCR results unless they're the primary destination
const OCR_CHAIN_FILTERS = [
  // Fast food
  'mcdonald', 'starbucks', 'burger king', 'kfc', 'subway', 'wendy',
  // Convenience stores
  'familymart', 'family mart', '7-eleven', '7eleven', 'lawson', 'ministop',
  // Gyms
  "gold's gym", 'anytime fitness', 'planet fitness',
  // Supermarkets
  'big c', 'tesco', 'carrefour', 'kaufland', 'walmart', 'costco', 'ozeki',
  // Fashion chains
  'h&m', 'zara', 'forever 21', 'uniqlo',
  // Telecom/banks/services (non-travel)
  'docomo', 'softbank', 'mizuho bank', 'smbc', 'mufg',
  // Misidentifications
  'snoopy museum',
];

// Filter out OCR-sourced locations that are just district/city/neighborhood names (too vague)
function filterOcrVagueLocations(locations: Location[]): Location[] {
  // Patterns that indicate a location is just an area name, not a specific venue
  const vagueAreaPatterns = [
    /district$/i,
    /\-gu$/i,     // Korean district suffix
    /\-dong$/i,   // Korean neighborhood suffix
    /\-si$/i,     // Korean city suffix
    /\-gun$/i,    // Korean county suffix
    /ward$/i,
    /airport$/i,
    /\bstation$/i, // Train/metro stations
    /\bcity$/i,    // City names (e.g., "Shinjuku City", "Shibuya")
  ];

  // Known vague area suffixes in location names
  const vagueAreaExact = new Set([
    'international airport', 'city hall',
  ]);

  // Single-word area/neighborhood names that OCR picks up from overlays
  const singleWordAreas = new Set([
    'shibuya', 'shinjuku', 'ginza', 'roppongi', 'harajuku', 'akihabara',
    'asakusa', 'ikebukuro', 'ueno', 'odaiba', 'omotesando', 'daikanyama',
    'shimokitazawa', 'nakameguro', 'ebisu', 'yoyogi', 'kichijoji',
    'gangnam', 'hongdae', 'myeongdong', 'insadong', 'itaewon',
    'sukhumvit', 'silom', 'sathorn', 'siam',
  ]);

  return locations.filter(loc => {
    // Only filter OCR-sourced locations
    if (loc.timestampSource !== 'ocr') return true;

    const name = normalizeForFilter(loc.name.toLowerCase().trim());

    // Filter areas/districts from OCR
    if (vagueAreaPatterns.some(p => p.test(name))) {
      console.log(`Filtered OCR vague area: "${loc.name}"`);
      return false;
    }

    // Filter exact matches for known non-recommendation places
    for (const vague of vagueAreaExact) {
      if (name.endsWith(vague)) {
        console.log(`Filtered OCR vague location: "${loc.name}"`);
        return false;
      }
    }

    // Filter single-word area names
    if (singleWordAreas.has(name)) {
      console.log(`Filtered OCR area name: "${loc.name}"`);
      return false;
    }

    // Filter chain stores from OCR (likely background signage)
    // Use normalizeQuotes to handle Unicode apostrophes (e.g., Gold's → Gold's)
    if (OCR_CHAIN_FILTERS.some(chain => name.includes(chain))) {
      console.log(`Filtered OCR chain store: "${loc.name}"`);
      return false;
    }

    return true;
  });
}

// Filter out locations that are just city/country/region names (too broad for any source)
// Uses primaryLocation to dynamically catch the video's own city, plus a static list of common cities
function filterBroadCityNames(locations: Location[], primaryLocation?: string): Location[] {
  // Extract city and country from primaryLocation (e.g., "Nice, France" → ["nice", "france"])
  const primaryParts = new Set<string>();
  if (primaryLocation) {
    primaryLocation.split(',').forEach(part => {
      const trimmed = part.trim().toLowerCase();
      if (trimmed.length > 1) primaryParts.add(trimmed);
    });
  }

  // Well-known cities/countries that should never be standalone locations
  // (they belong in primaryLocation or area, not as location entries)
  const broadNames = new Set([
    // Countries
    'france', 'germany', 'italy', 'spain', 'portugal', 'switzerland',
    'japan', 'china', 'korea', 'south korea', 'thailand', 'vietnam', 'indonesia',
    'usa', 'uk', 'england', 'australia', 'canada', 'mexico', 'brazil',
    'philippines', 'malaysia', 'singapore', 'taiwan', 'hong kong', 'india',
    'turkey', 'greece', 'croatia', 'czech republic', 'netherlands', 'belgium',
    // Continents/regions
    'europe', 'asia', 'africa', 'america', 'north america', 'south america',
    'southeast asia', 'east asia', 'middle east',
    // Major cities commonly extracted as broad locations
    'tokyo', 'osaka', 'kyoto', 'paris', 'london', 'new york', 'rome',
    'bangkok', 'seoul', 'taipei', 'berlin', 'barcelona', 'madrid',
    'amsterdam', 'prague', 'vienna', 'budapest', 'lisbon', 'athens',
    'istanbul', 'dubai', 'singapore', 'hong kong', 'sydney', 'melbourne',
    'toronto', 'vancouver', 'los angeles', 'san francisco', 'chicago',
    'nice', 'cannes', 'antibes', 'marseille', 'lyon', 'bordeaux',
    'florence', 'venice', 'milan', 'naples', 'bologna', 'turin',
    'munich', 'hamburg', 'cologne', 'frankfurt',
    'manila', 'cebu', 'bali', 'hanoi', 'ho chi minh city', 'saigon',
    'kuala lumpur', 'penang', 'chiang mai', 'phuket',
    'yokohama', 'kobe', 'nara', 'hiroshima', 'fukuoka', 'sapporo',
    'busan', 'jeju', 'incheon',
  ]);

  return locations.filter(loc => {
    const name = normalizeForFilter(loc.name.toLowerCase().trim());

    // Check against primaryLocation parts
    if (primaryParts.has(name)) {
      console.log(`Filtered broad city/country name: "${loc.name}" (matches primaryLocation "${primaryLocation}")`);
      return false;
    }

    // Check against known broad names
    if (broadNames.has(name)) {
      console.log(`Filtered broad city/country name: "${loc.name}" (known broad name)`);
      return false;
    }

    return true;
  });
}

// Filter out locations that share the same timestamp (likely from intros/lists, not actual visits)
// When multiple locations have the exact same timestamp, keep only the first one
function filterDuplicateTimestamps(locations: Location[]): Location[] {
  const timestampCounts: Record<number, number> = {};
  const timestampFirstSeen: Record<number, number> = {};

  // Count occurrences of each timestamp
  locations.forEach((loc, index) => {
    if (loc.timestampSeconds !== undefined) {
      const ts = loc.timestampSeconds;
      timestampCounts[ts] = (timestampCounts[ts] || 0) + 1;
      if (timestampFirstSeen[ts] === undefined) {
        timestampFirstSeen[ts] = index;
      }
    }
  });

  // Log timestamps with multiple locations
  const duplicateTimestamps = Object.entries(timestampCounts)
    .filter(([, count]) => count > 1)
    .map(([ts, count]) => `${ts}s (${count} locations)`);

  if (duplicateTimestamps.length > 0) {
    console.log(`Found duplicate timestamps: ${duplicateTimestamps.join(', ')}`);
  }

  // Filter: keep locations without timestamps, or first occurrence of each timestamp
  return locations.filter((loc, index) => {
    // Keep locations without timestamps
    if (loc.timestampSeconds === undefined) {
      return true;
    }

    const ts = loc.timestampSeconds;
    const count = timestampCounts[ts];

    // If this timestamp appears multiple times, only keep the first one
    if (count > 1) {
      const isFirst = timestampFirstSeen[ts] === index;
      if (!isFirst) {
        console.log(`Filtered duplicate timestamp location: "${loc.name}" at ${ts}s`);
      }
      return isFirst;
    }

    return true;
  });
}

// Extract country from an address string (usually the last part)
function extractCountryFromAddress(address: string | undefined): string | null {
  if (!address) return null;

  // Map of country aliases to a canonical name
  // This ensures "UK", "United Kingdom", "England" all normalize to the same value
  // IMPORTANT: More specific regions (Hong Kong, Macau, Taiwan) must come BEFORE 'china'
  // because addresses like "Hong Kong, China" would otherwise match 'china' first.
  const countryAliases: Record<string, string[]> = {
    'united kingdom': ['uk', 'united kingdom', 'england', 'scotland', 'wales'],
    'united states': ['usa', 'united states', 'u.s.a', 'u.s.'],
    'south korea': ['south korea', 'korea, republic'],
    'united arab emirates': ['uae', 'united arab emirates', 'dubai'],
    'japan': ['japan'],
    'thailand': ['thailand'],
    'hong kong': ['hong kong'],
    'macau': ['macau', 'macao'],
    'taiwan': ['taiwan'],
    'china': ['china'],
    'vietnam': ['vietnam'],
    'philippines': ['philippines'],
    'indonesia': ['indonesia'],
    'malaysia': ['malaysia'],
    'singapore': ['singapore'],
    'india': ['india'],
    'korea': ['korea'],
    'france': ['france'],
    'germany': ['germany'],
    'italy': ['italy'],
    'spain': ['spain'],
    'portugal': ['portugal'],
    'netherlands': ['netherlands'],
    'belgium': ['belgium'],
    'switzerland': ['switzerland'],
    'austria': ['austria'],
    'greece': ['greece'],
    'turkey': ['turkey', 'türkiye'],
    'canada': ['canada'],
    'mexico': ['mexico'],
    'brazil': ['brazil'],
    'argentina': ['argentina'],
    'australia': ['australia'],
    'new zealand': ['new zealand'],
    'egypt': ['egypt'],
    'morocco': ['morocco'],
    'south africa': ['south africa'],
    'qatar': ['qatar'],
    'saudi arabia': ['saudi arabia'],
    'czech republic': ['czech republic', 'czechia'],
    'romania': ['romania'],
  };

  const lower = address.toLowerCase();

  for (const [canonical, aliases] of Object.entries(countryAliases)) {
    for (const alias of aliases) {
      if (lower.includes(alias)) {
        return canonical;
      }
    }
  }

  return null;
}

// Detect if video title mentions multiple countries
function isMultiCountryVideo(title: string): boolean {
  const countryMentions = [
    'japan', 'korea', 'south korea', 'china', 'taiwan', 'thailand', 'vietnam',
    'philippines', 'indonesia', 'malaysia', 'singapore', 'india',
    'france', 'germany', 'italy', 'spain', 'portugal', 'uk', 'england',
    'netherlands', 'belgium', 'switzerland', 'austria', 'greece', 'turkey',
    'usa', 'united states', 'canada', 'mexico', 'brazil', 'argentina',
    'australia', 'new zealand', 'egypt', 'morocco',
  ];

  const lowerTitle = title.toLowerCase();
  let countriesFound = 0;

  for (const country of countryMentions) {
    if (lowerTitle.includes(country)) {
      countriesFound++;
      if (countriesFound >= 2) return true;
    }
  }

  // Also check for common multi-country patterns
  const multiCountryPatterns = [
    /\band\b.*\b(japan|korea|thailand|vietnam|france|italy|spain)/i,
    /\+.*\b(japan|korea|thailand|vietnam|france|italy|spain)/i,
    /\/.*\b(japan|korea|thailand|vietnam|france|italy|spain)/i,
    /asia trip/i,
    /europe trip/i,
    /multi.*country/i,
  ];

  return multiCountryPatterns.some(pattern => pattern.test(title));
}

// Filter out locations that geocoded to a different country than the video's primary location
function filterByCountry(locations: Location[], primaryLocation: string | undefined, videoTitle?: string): Location[] {
  // Skip country filter for multi-country videos
  if (videoTitle && isMultiCountryVideo(videoTitle)) {
    console.log('Multi-country video detected - skipping country filter');
    return locations;
  }

  if (!primaryLocation) return locations;

  const primaryCountry = extractCountryFromAddress(primaryLocation);
  if (!primaryCountry) return locations;

  console.log(`Filtering locations by country: ${primaryCountry}`);

  return locations.filter(loc => {
    // If no address, keep the location (benefit of doubt)
    if (!loc.address) return true;

    const locCountry = extractCountryFromAddress(loc.address);

    // If we can't determine country from address, keep it
    if (!locCountry) return true;

    // Check if countries match
    const matches = locCountry === primaryCountry;

    if (!matches) {
      console.log(`Filtered out "${loc.name}" - geocoded to ${locCountry}, expected ${primaryCountry}`);
    }

    return matches;
  });
}

// Parse timestamps directly from video description text
// Handles formats like "2:30 Restaurant Name", "02:30 - Restaurant Name", "1:15:00 Place Name"
function parseDescriptionTimestamps(description: string): Map<string, { timestamp: string; seconds: number }> {
  const timestampMap = new Map<string, { timestamp: string; seconds: number }>();

  // Match patterns like "2:30 Place Name" or "02:30 - Place Name" or "1:15:00 Place Name"
  const patterns = [
    /(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:]\s*(.+?)(?:\n|$)/gm,
    /(\d{1,2}:\d{2}(?::\d{2})?)\s+([A-Z][^\n]{2,50})(?:\n|$)/gm,
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(description)) !== null) {
      const timestampStr = match[1];
      const placeName = match[2].trim().replace(/[*#]/g, '').trim();

      // Skip very short names or common non-place words
      if (placeName.length < 3) continue;
      if (/^(intro|outro|end|start|beginning|subscribe|like|comment|thanks)/i.test(placeName)) continue;

      // Parse timestamp to seconds
      const parts = timestampStr.split(':').map(Number);
      let seconds = 0;
      if (parts.length === 2) {
        seconds = parts[0] * 60 + parts[1];
      } else if (parts.length === 3) {
        seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
      }

      timestampMap.set(placeName.toLowerCase(), { timestamp: timestampStr, seconds });
    }
  }

  return timestampMap;
}

// Enrich locations with timestamps parsed from description
function enrichWithDescriptionTimestamps(locations: Location[], description: string): Location[] {
  const timestampMap = parseDescriptionTimestamps(description);
  if (timestampMap.size === 0) return locations;

  console.log(`Found ${timestampMap.size} timestamps in description`);

  return locations.map(loc => {
    // Skip if already has a timestamp
    if (loc.timestampSeconds !== undefined) return loc;

    const lowerName = loc.name.toLowerCase();

    // Try exact match first
    if (timestampMap.has(lowerName)) {
      const ts = timestampMap.get(lowerName)!;
      console.log(`Enriched "${loc.name}" with description timestamp ${ts.timestamp}`);
      return { ...loc, timestamp: ts.timestamp, timestampSeconds: ts.seconds };
    }

    // Try partial match (location name contained in description entry or vice versa)
    for (const [descName, ts] of timestampMap.entries()) {
      if (lowerName.includes(descName) || descName.includes(lowerName)) {
        console.log(`Enriched "${loc.name}" with description timestamp ${ts.timestamp} (partial match: "${descName}")`);
        return { ...loc, timestamp: ts.timestamp, timestampSeconds: ts.seconds };
      }
    }

    return loc;
  });
}

function countSpecificLocations(locations: Location[]): number {
  if (locations.length === 0) return 0;

  const specificCategories = ['food', 'restaurant', 'cafe', 'bar', 'attraction', 'hotel', 'shopping', 'viewpoint', 'museum', 'market'];
  const broadCategories = ['area', 'neighborhood', 'district', 'region', 'city', 'town', 'quarter'];
  let specificCount = 0;

  for (const loc of locations) {
    const category = (loc.category || '').toLowerCase();

    // Skip if category is explicitly broad
    if (broadCategories.some(cat => category.includes(cat))) {
      continue;
    }

    // Count if category is specific AND has an address (proves it's a real venue)
    if (specificCategories.some(cat => category.includes(cat))) {
      if (loc.address && loc.address.length > 15) {
        specificCount++;
      }
    }
  }

  return specificCount;
}

// Timeout wrapper - returns null if timeout exceeded
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  const timeoutPromise = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]);
}

// Max processing time before returning partial results (50s to leave buffer for geocoding)
const MAX_PROCESSING_TIME_MS = 50000;

// Helper to mark gap-fill as done when no new locations were found
async function markGapFillDone(
  videoId: string, videoTitle: string, youtubeUrl: string,
  locations: Location[], primaryLocation: string | undefined,
  ocrTranscript: string, totalStartTime: number, userId?: string
) {
  await saveActiveProcessing({
    videoId, videoTitle, youtubeUrl, locations, primaryLocation,
    ocrPending: false,
    updatedAt: new Date().toISOString(),
    phase: 'complete',
  });
  await saveResult({
    videoId, videoTitle, youtubeUrl, locations, primaryLocation,
    processedAt: new Date().toISOString(),
    cost: 0,
    processingTime: (Date.now() - totalStartTime) / 1000,
    locationCount: locations.length,
    coveragePasses: 2,
    ocrTranscript,
    debugLogs: [{ autoGapFill: true, newLocationsFound: 0, totalLocations: locations.length, timestamp: new Date().toISOString() }],
    processedBy: userId,
  });
  console.log('Auto gap-fill: Marked as done (coveragePasses: 2), no new locations');
}

export async function POST(request: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };

      try {
        const { youtubeUrl, userId } = await request.json();

        if (!youtubeUrl) {
          send({ type: 'error', error: 'YouTube URL is required' });
          controller.close();
          return;
        }

        const videoId = extractVideoId(youtubeUrl);
        if (!videoId) {
          send({ type: 'error', error: 'Invalid YouTube URL' });
          controller.close();
          return;
        }

        const totalStartTime = Date.now();

        // Check cache first
        send({ type: 'status', message: 'Checking cache...', tier: 0, locationCount: 0 });
        console.log(`DEBUG: youtubeUrl=${youtubeUrl}, extracted videoId=${videoId}`);
        console.log(`Checking cache for videoId: ${videoId}`);
        const cachedResult = await getCachedResult(videoId);
        console.log(`DEBUG: getCachedResult returned: ${cachedResult ? 'found' : 'null'}, locations: ${cachedResult?.locations?.length ?? 'N/A'}`);
        console.log(`Cache result: ${cachedResult ? `found with ${cachedResult.coveragePasses} passes, ${cachedResult.locations.length} locations` : 'not found'}`);

        // Start OCR early (before Tier 1 analysis) to give it more time
        // This helps avoid cold start issues - it warms up while we do Tier 1
        // NOTE: Only start Supadata early on FIRST run - skip on gap-filling since transcript is cached
        let earlyOcrPromise: Promise<Awaited<ReturnType<typeof getGeminiOCR>> | null> | null = null;
        let earlySupadataPromise: Promise<Awaited<ReturnType<typeof getSupadataTranscript>> | null> | null = null;

        // Handle undefined coveragePasses from old cache entries (treat as 0)
        const cachedPasses = cachedResult?.coveragePasses || 0;
        console.log(`DEBUG: raw coveragePasses=${cachedResult?.coveragePasses}, type=${typeof cachedResult?.coveragePasses}, cachedPasses=${cachedPasses}, ===1: ${cachedPasses === 1}, >=2: ${cachedPasses >= 2}`);
        // Gap filling triggers when we have a cached result with locations but not full coverage yet
        const willBeGapFilling = cachedResult && cachedResult.locations.length > 0 && cachedPasses < 2;

        if (!cachedResult || willBeGapFilling) {
          console.log('Starting OCR early to avoid cold start...');
          earlyOcrPromise = getGeminiOCR(youtubeUrl).catch((err) => {
            console.log('Early OCR error:', err.message);
            return null;
          });

          // Only fetch Supadata on first run - transcript doesn't change, so skip on gap-filling
          if (!willBeGapFilling) {
            console.log('First run - also starting Supadata early...');
            earlySupadataPromise = getSupadataTranscript(youtubeUrl).catch((err) => {
              console.log('Early Supadata error:', err.message);
              return null;
            });
          } else {
            console.log('Gap-filling mode - skipping Supadata (transcript cached from first run)');
          }
        }

        // If cached with full coverage (2+ passes), return immediately
        if (cachedResult && cachedPasses >= 2) {
          console.log(`Using cached result with FULL coverage (${cachedResult.coveragePasses} passes, processCount: ${cachedResult.processCount || 0})`);
          // Increment process count for analytics (track popular videos)
          await incrementProcessCount(videoId);
          send({
            type: 'videoInfo',
            videoTitle: cachedResult.videoTitle,
            durationMinutes: 0
          });
          send({
            type: 'complete',
            locations: cachedResult.locations,
            videoTitle: cachedResult.videoTitle,
            youtubeUrl: cachedResult.youtubeUrl,
            primaryLocation: cachedResult.primaryLocation,
            locationCount: cachedResult.locations.length,
            fromCache: true,
            debug: {
              cached: true,
              coveragePasses: 2,
              originalProcessingTime: cachedResult.processingTime,
              ocrDebugRuns: cachedResult.ocrDebugRuns || [],
              debugLogs: cachedResult.debugLogs || [],
            }
          });
          controller.close();
          return;
        }

        // If cached with 1 pass, run gap-filling mode
        let isGapFilling = false;
        let existingLocations: Location[] = [];
        let existingOcrText = '';

        // If we have a cached result but coveragePasses is not 2 yet, run gap-filling
        // This handles cases where coveragePasses might be 0, 1, undefined, or NaN
        console.log(`DEBUG gap-fill check: cachedResult=${!!cachedResult}, locations.length=${cachedResult?.locations?.length}, cachedPasses=${cachedPasses}, willGapFill=${cachedResult && cachedResult.locations.length > 0 && cachedPasses < 2}`);
        if (cachedResult && cachedResult.locations.length > 0 && cachedPasses < 2) {
          console.log(`Found cache with ${cachedResult.locations.length} locations, coveragePasses=${cachedPasses} - running gap-filling mode`);
          isGapFilling = true;
          existingLocations = cachedResult.locations;
          existingOcrText = cachedResult.ocrTranscript || '';

          // Send cached locations and immediately navigate user to results page
          // OCR gap-fill continues in background via Firebase updates
          send({
            type: 'partial_complete',
            locations: existingLocations,
            videoTitle: cachedResult.videoTitle,
            youtubeUrl,
            primaryLocation: cachedResult.primaryLocation,
            locationCount: existingLocations.length,
            ocrPending: true,
          });

          // Save to activeProcessing so results page gets Firebase updates
          await saveActiveProcessing({
            videoId,
            videoTitle: cachedResult.videoTitle,
            youtubeUrl,
            locations: existingLocations,
            primaryLocation: cachedResult.primaryLocation,
            ocrPending: true,
            updatedAt: new Date().toISOString(),
            phase: 'tier1',
          });
        }

        let allLocations: Location[] = isGapFilling ? [...existingLocations] : [];
        let videoTitle = cachedResult?.videoTitle || 'Unknown Video';
        let primaryLocation: string | undefined = normalizePrimaryLocation(cachedResult?.primaryLocation);
        let ocrTranscript = '';
        let ocrTimestampsForGapFill: OcrTextWithTimestamp[] = [];

        // Timing and stats tracking
        let tier1Duration = 0;
        let tier1Locations = 0;
        let tier2Duration = 0;
        let tier2Locations = 0;
        let tier3Duration = 0;
        let tier3Locations = 0;
        let descriptionLength = 0;
        let ocrTextLength = 0;
        let supadataTextLength = 0;

        // Detailed timing breakdown
        let youtubeApiFetch = 0;
        let tier1ClaudeExtraction = 0;
        let googlePlacesVerification = 0;
        let ocrApiWait = 0;
        let supadataApiWait = 0;
        let tier2ClaudeExtraction = 0;
        let tier3ClaudeExtraction = 0;
        let geocodingDuration = 0;
        let cacheSaveDuration = 0;
        let videoDurationSeconds = 0;

        // TIER 1: Get video description
        const tier1StartTime = Date.now();
        send({ type: 'status', message: 'Analyzing video...', tier: 1, locationCount: countUniqueLocations(allLocations) });

        const youtubeApiStart = Date.now();
        const descriptionResult = await getVideoInfo(youtubeUrl);
        youtubeApiFetch = Date.now() - youtubeApiStart;

        if (descriptionResult.success && descriptionResult.transcript) {
          videoTitle = descriptionResult.videoTitle || videoTitle;
          descriptionLength = descriptionResult.transcript.length;

          // Store video duration for timestamp validation
          videoDurationSeconds = (descriptionResult.durationMinutes || 0) * 60;

          // Send video info including duration for time estimate
          send({
            type: 'videoInfo',
            videoTitle,
            durationMinutes: descriptionResult.durationMinutes || 0
          });

          // Check video duration
          if (descriptionResult.durationMinutes && descriptionResult.durationMinutes > 120) {
            send({ type: 'error', error: `Video is too long (${descriptionResult.durationMinutes} minutes). Please use videos under 2 hours.` });
            controller.close();
            return;
          }

          // Check if video is travel-related
          if (!isTravelVideo(videoTitle, descriptionResult.transcript)) {
            send({ type: 'error', error: 'This video does not appear to be travel-related. Please use travel, food, or location recommendation videos.' });
            controller.close();
            return;
          }

          send({ type: 'status', message: 'Finding places...', tier: 1, locationCount: countUniqueLocations(allLocations) });

          // Analyze description with Gemini
          const claudeStart = Date.now();
          const descAnalysis = await extractLocations(descriptionResult.transcript, videoTitle, 'description');
          tier1ClaudeExtraction = Date.now() - claudeStart;

          if (descAnalysis.success && descAnalysis.locations) {
            // Enrich locations with timestamps parsed directly from description
            const enrichedLocations = enrichWithDescriptionTimestamps(descAnalysis.locations, descriptionResult.transcript);
            const taggedLocations = enrichedLocations.map(loc => ({ ...loc, source: 'description' as const }));
            const newLocations = taggedLocations.filter(
              (loc) => !allLocations.some((existing) => existing.name === loc.name)
            );
            allLocations = [...allLocations, ...newLocations];
            tier1Locations = newLocations.length;
            if (!primaryLocation) {
              primaryLocation = descAnalysis.primaryLocation;
            }
            send({
              type: 'progress',
              message: `Found ${allLocations.length} places`,
              tier: 1,
              locationCount: countUniqueLocations(allLocations)
            });
          }
        }
        tier1Duration = Date.now() - tier1StartTime;

        // Check if we need TIER 2 & 3 by verifying locations with Google Places API
        const locationsToVerify = isGapFilling
          ? allLocations.filter(loc => !existingLocations.some(existing => existing.name === loc.name))
          : allLocations;

        // Use Google Places to count REAL specific venues (not neighborhoods/areas)
        let specificLocationsFromTier1 = 0;
        if (locationsToVerify.length >= 5) {
          send({
            type: 'status',
            message: 'Verifying locations...',
            tier: 1,
            locationCount: countUniqueLocations(allLocations)
          });
          const placesVerifyStart = Date.now();
          specificLocationsFromTier1 = await countSpecificVenues(locationsToVerify, primaryLocation);
          googlePlacesVerification = Date.now() - placesVerifyStart;
          console.log(`Tier 1 verified: ${specificLocationsFromTier1}/${locationsToVerify.length} are specific venues in ${(googlePlacesVerification/1000).toFixed(1)}s`);
        }

        // TIER 2 & 3: Run OCR + Supadata in PARALLEL (like iOS app)
        // Only skip if we have 5+ VERIFIED specific venues from description
        const needsTier2And3 = specificLocationsFromTier1 < 5;
        let ocrDebugData: Record<string, unknown> | null = null;
        let ocrDownloadTimeMs: number | undefined;

        if (needsTier2And3) {
          const tier2And3StartTime = Date.now();
          send({
            type: 'status',
            message: 'Scanning video and captions...',
            tier: 2,
            locationCount: countUniqueLocations(allLocations)
          });

          // Run OCR (and Supadata only on first run) in parallel
          // OPTIMIZATION: Skip Supadata on gap-filling since transcript is cached
          const ocrStartTime = Date.now();

          // Keep the raw OCR promise alive (no timeout) so it can finish in background
          const rawOcrPromise = earlyOcrPromise || getGeminiOCR(youtubeUrl);

          // Race OCR against a 120s soft timeout (single-call v2: 90s Fly timeout + network overhead)
          const ocrPromiseWithTiming = withTimeout(rawOcrPromise, 120000)
          .then(result => {
            ocrApiWait = Date.now() - ocrStartTime;
            return result;
          });

          let ocrResult: Awaited<ReturnType<typeof getGeminiOCR>> | null = null;
          let supadataResult: Awaited<ReturnType<typeof getSupadataTranscript>> | null = null;

          // Start Supadata promise (runs in parallel with OCR which already started)
          const supadataStartTime = Date.now();
          const supadataPromiseWithTiming = isGapFilling
            ? Promise.resolve(null) // Skip Supadata on gap-filling
            : (earlySupadataPromise
                ? withTimeout(earlySupadataPromise, 120000)
                : withTimeout(getSupadataTranscript(youtubeUrl), 120000)
              ).then(result => {
                supadataApiWait = Date.now() - supadataStartTime;
                return result;
              });

          // PROGRESSIVE LOADING: Wait for Supadata first (it's faster)
          // OCR continues running in background
          if (isGapFilling) {
            console.log('Gap-filling mode: Skipping Supadata, waiting for OCR only');
            supadataApiWait = 0;
          } else {
            supadataResult = await supadataPromiseWithTiming;
            console.log(`Supadata API: ${(supadataApiWait/1000).toFixed(1)}s - ${supadataResult?.success ? `${supadataResult.transcript?.length || 0} chars` : 'failed/timeout'}`);
          }

          // Process Supadata results (Tier 3 - captions)
          // OPTIMIZATION: Skip Tier 3 Claude analysis on gap-filling runs since transcript doesn't change
          const tier3StartTime = Date.now();
          if (isGapFilling) {
            // Gap-filling mode: transcript is same, locations already cached - skip Claude call
            console.log('Gap-filling mode: Skipping Tier 3 Claude analysis (using cached caption locations)');
            tier3Duration = 0;
            tier3ClaudeExtraction = 0;
            supadataTextLength = 0; // Not fetched
            // Locations from captions are already in existingLocations (loaded at start)
          } else if (supadataResult && supadataResult.success && supadataResult.transcript) {
            // First run: analyze captions with Claude
            supadataTextLength = supadataResult.transcript.length;

            send({
              type: 'status',
              message: 'Analyzing captions...',
              tier: 3,
              locationCount: countUniqueLocations(allLocations)
            });

            const tier3ClaudeStart = Date.now();
            const supadataAnalysis = await extractLocations(supadataResult.transcript, videoTitle, 'captions');
            tier3ClaudeExtraction = Date.now() - tier3ClaudeStart;

            if (supadataAnalysis && supadataAnalysis.success && supadataAnalysis.locations) {
              // Mark Supadata locations with timestamp source (more accurate than OCR)
              const locationsWithSource = supadataAnalysis.locations.map(loc => ({
                ...loc,
                timestampSource: 'supadata' as const,
                source: 'captions' as const,
              }));

              const newLocations = locationsWithSource.filter(
                (loc) => !allLocations.some((existing) => existing.name.toLowerCase() === loc.name.toLowerCase())
              );
              tier3Locations = newLocations.length;
              allLocations = [...allLocations, ...newLocations];
              if (!primaryLocation && supadataAnalysis.primaryLocation) {
                primaryLocation = supadataAnalysis.primaryLocation;
              }
              if (newLocations.length > 0) {
                send({
                  type: 'progress',
                  message: `Found ${newLocations.length} places from captions`,
                  tier: 3,
                  locationCount: countUniqueLocations(allLocations)
                });
              }
            }
            tier3Duration = Date.now() - tier3StartTime;
          } else {
            console.log('Supadata failed or timed out');
            tier3Duration = Date.now() - tier3StartTime;
          }

          // ============================================
          // PROGRESSIVE LOADING: Send Tier 1+3 results early
          // ============================================
          if (allLocations.length > 0 && !isGapFilling) {
            console.log(`Progressive loading: Geocoding ${allLocations.length} Tier 1+3 locations...`);
            send({
              type: 'status',
              message: 'Mapping initial places...',
              tier: 3,
              locationCount: countUniqueLocations(allLocations)
            });

            // Geocode Tier 1+3 locations
            // NOTE: Don't apply country filtering to partial results - it's too aggressive
            // Country filtering will be applied to final results after OCR completes
            const partialGeocodeStart = Date.now();
            const partialGeocoded = await geocodeLocations(filterBroadCityNames(deduplicateLocations(allLocations), primaryLocation), primaryLocation);
            console.log(`Progressive loading: Geocoded ${partialGeocoded.length} locations in ${((Date.now() - partialGeocodeStart) / 1000).toFixed(1)}s`);

            // Only send partial results if we have locations after geocoding
            if (partialGeocoded.length > 0) {
              // Save to Firebase for realtime updates
              await saveActiveProcessing({
                videoId,
                videoTitle,
                youtubeUrl,
                locations: partialGeocoded,
                primaryLocation,
                ocrPending: true,
                updatedAt: new Date().toISOString(),
                phase: 'tier1+3',
              });

              // Send partial results - this triggers redirect to results page
              send({
                type: 'partial_complete',
                locations: partialGeocoded,
                videoTitle,
                youtubeUrl,
                primaryLocation,
                locationCount: partialGeocoded.length,
                ocrPending: true,
              });
              console.log(`Progressive loading: Sent ${partialGeocoded.length} partial results, OCR still processing...`);
            } else {
              console.log('Progressive loading: No locations after geocoding, waiting for OCR...');
            }
          }

          // Now wait for OCR to complete (it's been running in background)
          console.log('Waiting for OCR to complete...');
          ocrResult = await ocrPromiseWithTiming;
          const ocrCompletedAt = Date.now();
          // Capture Fly chunk debug data and download time if available
          if (ocrResult && 'ocrDebug' in ocrResult) {
            ocrDebugData = (ocrResult as { ocrDebug?: Record<string, unknown> }).ocrDebug || null;
          }
          if (ocrResult && 'downloadTimeMs' in ocrResult) {
            ocrDownloadTimeMs = (ocrResult as { downloadTimeMs?: number }).downloadTimeMs;
          }
          console.log(`[OCR_TIMING] videoId=${videoId}, downloadTime=${ocrDownloadTimeMs ? (ocrDownloadTimeMs/1000).toFixed(1) + 's' : 'N/A'}, ocrApiWait=${(ocrApiWait/1000).toFixed(1)}s, totalElapsed=${((ocrCompletedAt - totalStartTime)/1000).toFixed(1)}s, success=${ocrResult?.success ?? false}, timedOut=${ocrResult === null}, textLength=${ocrResult?.transcript?.length ?? 0}, chunks=${ocrDebugData ? JSON.stringify((ocrDebugData as Record<string, unknown>).chunkResults) : 'N/A'}`);

          // Process OCR results (Tier 2 - video text)
          const tier2StartTime = Date.now();
          if (ocrResult && ocrResult.success && ocrResult.transcript && ocrResult.transcript.length > 0) {
            ocrTextLength = ocrResult.transcript.length;

            // Store flat transcript for cache (backward compat)
            if (isGapFilling) {
              ocrTranscript = `${existingOcrText} ${ocrResult.transcript}`.trim();
            } else {
              ocrTranscript = ocrResult.transcript;
            }

            // Store timestamps for gap-fill merging later
            const currentOcrTimestamps = ocrResult.textWithTimestamps || [];
            ocrTimestampsForGapFill = currentOcrTimestamps;

            // Use structured format for extraction (each segment on its own line)
            const structuredOcrText = formatOcrSegments(currentOcrTimestamps);
            const extractionInput = structuredOcrText || ocrTranscript; // fallback to flat if no timestamps

            send({
              type: 'status',
              message: 'Analyzing video text...',
              tier: 2,
              locationCount: countUniqueLocations(allLocations)
            });

            const tier2ClaudeStart = Date.now();
            const ocrAnalysis = await extractLocations(extractionInput, videoTitle, 'ocr');
            tier2ClaudeExtraction = Date.now() - tier2ClaudeStart;

            if (ocrAnalysis && ocrAnalysis.success && ocrAnalysis.locations) {
              // Get OCR timestamps from the API response
              const ocrTimestamps = ocrResult.textWithTimestamps || [];

              // Log if OCR timestamps exceed video duration (parallel OCR can produce bad timestamps)
              const maxOcrTimestamp = Math.max(0, ...ocrTimestamps.map(t => t.timestampSeconds || 0));
              if (maxOcrTimestamp > videoDurationSeconds + 60) {
                console.log(`OCR timestamps exceed video duration: max OCR=${maxOcrTimestamp}s vs video=${videoDurationSeconds}s - will ignore out-of-range timestamps`);
              }

              // Mark OCR locations with timestamp source and try to match timestamps
              const locationsWithSource = ocrAnalysis.locations.map(loc => {
                const location = {
                  ...loc,
                  timestampSource: 'ocr' as const,
                  source: 'ocr' as const,
                };

                // Try to find the BEST matching timestamp from OCR text segments
                // Strategy: find all OCR segments containing the location name, then pick the best
                // Only consider timestamps within the video duration (parallel OCR can produce bad timestamps)
                const locNameLower = loc.name.toLowerCase();
                const candidates = ocrTimestamps.filter(t => {
                  if (t.timestampSeconds === null) return false;
                  // Skip timestamps beyond video duration (OCR artifact from parallel chunking)
                  if (videoDurationSeconds > 0 && t.timestampSeconds > videoDurationSeconds) return false;
                  const textLower = t.text.toLowerCase();
                  // Only match if location name is in the text (not the reverse for short texts)
                  // This prevents "Thai" matching random text containing "thai"
                  if (textLower.includes(locNameLower)) return true;
                  // Allow reverse match only if the OCR text is substantial (4+ chars)
                  // and makes up a significant portion of the location name
                  if (t.text.length >= 4 && locNameLower.includes(textLower)) {
                    // The OCR text should be at least 60% of the location name
                    if (t.text.length / loc.name.length >= 0.6) return true;
                  }
                  return false;
                });

                if (candidates.length > 0) {
                  // Score each candidate: prefer most specific matches
                  const scored = candidates.map(t => {
                    const textLen = t.text.length;
                    const nameLen = locNameLower.length;
                    // Higher specificity = OCR text is mostly the location name
                    const specificity = nameLen / Math.max(textLen, 1);
                    // Penalize very early timestamps (likely title cards/intros)
                    const introPenalty = (t.timestampSeconds || 0) < 10 ? -0.5 : 0;
                    // Bonus for text that closely matches the name length (exact title match)
                    const exactBonus = Math.abs(textLen - nameLen) < 5 ? 0.3 : 0;
                    return { timestamp: t, score: specificity + introPenalty + exactBonus };
                  });
                  scored.sort((a, b) => b.score - a.score);
                  const best = scored[0].timestamp;
                  location.timestampSeconds = best.timestampSeconds!;
                  location.timestamp = best.timestampFormatted || undefined;
                } else {
                  // No valid OCR timestamp match found - clear any Gemini-hallucinated timestamps
                  // OCR text has no timestamps, so any timestamp from Gemini extraction is fabricated
                  location.timestamp = undefined;
                  location.timestampSeconds = undefined;
                }

                // Also validate: if Gemini returned a timestamp for OCR source, verify it's within video duration
                if (location.timestampSeconds !== undefined && videoDurationSeconds > 0 && location.timestampSeconds > videoDurationSeconds) {
                  location.timestamp = undefined;
                  location.timestampSeconds = undefined;
                }

                return location;
              });

              const newLocations = locationsWithSource.filter(
                (loc) => !allLocations.some((existing) =>
                  normalizeForFilter(existing.name.toLowerCase()) === normalizeForFilter(loc.name.toLowerCase()) ||
                  isSimilarName(existing.name, loc.name)
                )
              );
              tier2Locations = newLocations.length;
              allLocations = [...allLocations, ...newLocations];
              if (!primaryLocation && ocrAnalysis.primaryLocation) {
                primaryLocation = ocrAnalysis.primaryLocation;
              }
              if (newLocations.length > 0) {
                send({
                  type: 'progress',
                  message: `Found ${newLocations.length} places from video`,
                  tier: 2,
                  locationCount: countUniqueLocations(allLocations)
                });
              }
            }
          } else if (ocrResult === null) {
            console.log('OCR timed out after 60s, proceeding without it');
            // Let OCR continue in background - process and save results when available
            // This ensures gap-filling run has OCR data to work with
            rawOcrPromise.then(async (lateResult) => {
              if (lateResult && lateResult.success && lateResult.transcript && lateResult.transcript.length > 0) {
                console.log(`Late OCR completed with ${lateResult.transcript.length} chars - processing for cache update`);
                try {
                  // Process late OCR results through Gemini (use structured format if timestamps available)
                  const lateTimestamps = lateResult.textWithTimestamps || [];
                  const lateStructuredText = formatOcrSegments(lateTimestamps);
                  const lateOcrAnalysis = await extractLocations(lateStructuredText || lateResult.transcript, videoTitle, 'ocr');
                  if (lateOcrAnalysis && lateOcrAnalysis.success && lateOcrAnalysis.locations && lateOcrAnalysis.locations.length > 0) {
                    console.log(`Late OCR found ${lateOcrAnalysis.locations.length} additional locations - saving OCR transcript for gap-filling`);
                    // Save the OCR transcript to cache so gap-filling can use it
                    // We don't modify the cached locations here (too risky without full pipeline)
                    // but saving the ocrTranscript means gap-filling will have it
                    const existingCache = await getCachedResult(videoId);
                    if (existingCache && existingCache.coveragePasses === 1) {
                      await saveResult({
                        ...existingCache,
                        ocrTranscript: lateResult.transcript,
                      });
                      console.log('Updated cache with late OCR transcript for gap-filling');
                    }
                  }
                } catch (err) {
                  console.log('Error processing late OCR:', err);
                }
              }
            }).catch(() => { /* ignore late failures */ });
          } else if (ocrResult && ocrResult.transcript?.length === 0) {
            console.log('OCR returned empty');
          }
          tier2Duration = Date.now() - tier2StartTime;

          console.log(`Tier 2+3 parallel completed in ${((Date.now() - tier2And3StartTime) / 1000).toFixed(1)}s`);
        }

        if (allLocations.length === 0) {
          send({ type: 'error', error: 'No places found in this video. Try a different travel video.' });
          controller.close();
          return;
        }

        // Final geocoding
        send({
          type: 'status',
          message: 'Mapping places...',
          tier: 4,
          locationCount: countUniqueLocations(allLocations)
        });

        const geocodeStart = Date.now();
        // Apply filters: dedup → vague → OCR vague → broad cities → invalid timestamps → duplicate timestamps → geocode
        const deduplicated = deduplicateLocations(allLocations);
        const noVague = filterVagueLocations(deduplicated);
        const noOcrVague = filterOcrVagueLocations(noVague);
        const noBroadCities = filterBroadCityNames(noOcrVague, primaryLocation);
        const validTimestamps = filterInvalidTimestamps(noBroadCities, videoDurationSeconds);
        const filtered = filterDuplicateTimestamps(validTimestamps);
        const filterPipeline = `${allLocations.length}->${deduplicated.length}->${noVague.length}->${noOcrVague.length}->${noBroadCities.length}->${validTimestamps.length}->${filtered.length}`;
        console.log(`Filters: ${allLocations.length} -> ${deduplicated.length} (dedup) -> ${noVague.length} (vague) -> ${noOcrVague.length} (ocrVague) -> ${noBroadCities.length} (broadCity) -> ${validTimestamps.length} (invalidTS) -> ${filtered.length} (dupTS)`);
        let allGeocoded = await geocodeLocations(filtered, primaryLocation);
        geocodingDuration = Date.now() - geocodeStart;

        const geocodedWithCoords = allGeocoded.filter(l => l.coordinates).length;
        const geocodedNoCoords = allGeocoded.filter(l => !l.coordinates).length;
        console.log(`Geocode results: ${geocodedWithCoords} with coords, ${geocodedNoCoords} without coords (of ${filtered.length} input)`);

        // Filter out locations that geocoded to a different country (OCR false positives)
        // Skip filter for multi-country videos (e.g., "Korea and Japan travel vlog")
        const beforeCountryFilter = allGeocoded.length;
        allGeocoded = filterByCountry(allGeocoded, primaryLocation, videoTitle);
        const countryFilterRemoved = beforeCountryFilter - allGeocoded.length;
        if (countryFilterRemoved > 0) {
          console.log(`Country filter removed ${countryFilterRemoved} locations`);
        }

        // Filter out locations without valid addresses/coordinates
        const beforeGeoFilter = allGeocoded.length;
        allGeocoded = filterInvalidGeocodes(allGeocoded);
        const invalidGeoRemoved = beforeGeoFilter - allGeocoded.length;
        if (invalidGeoRemoved > 0) {
          console.log(`Invalid geocode filter removed ${invalidGeoRemoved} locations`);
        }

        // Post-geocoding dedup: remove duplicates by placeId (catches cross-source dupes)
        // Pre-geocoding dedup can't catch these because names may differ slightly across sources
        {
          const seen = new Map<string, number>();
          const beforePlaceIdDedup = allGeocoded.length;
          allGeocoded = allGeocoded.filter((loc, idx) => {
            if (!loc.placeId) return true;
            if (seen.has(loc.placeId)) {
              const firstIdx = seen.get(loc.placeId)!;
              console.log(`Post-geocode dedup: "${loc.name}" (${loc.timestampSource || 'desc'}) same placeId as "${allGeocoded[firstIdx].name}"`);
              return false;
            }
            seen.set(loc.placeId, idx);
            return true;
          });
          if (allGeocoded.length < beforePlaceIdDedup) {
            console.log(`PlaceId dedup removed ${beforePlaceIdDedup - allGeocoded.length} duplicates`);
          }
        }

        // IMPORTANT: Ensure we never lose previously cached locations
        // Merge geocoded results with cached locations, keeping all cached locations
        if (cachedResult && cachedResult.locations.length > 0) {
          const cachedLocations = cachedResult.locations;

          // Add any cached locations that aren't in the new results
          for (const cachedLoc of cachedLocations) {
            const existsInNew = allGeocoded.some(
              (loc) => loc.name.toLowerCase() === cachedLoc.name.toLowerCase()
            );
            if (!existsInNew) {
              allGeocoded.push(cachedLoc);
            }
          }

          console.log(`Merged: ${cachedLocations.length} cached + new = ${allGeocoded.length} total (never decreases)`);
        }

        const totalDuration = Date.now() - totalStartTime;

        // Check if we have any locations after geocoding and filtering
        if (allGeocoded.length === 0) {
          send({
            type: 'error',
            error: 'No places found in this video. Try a different travel video.',
            debug: {
              filterPipeline,
              postGeocodePipeline: `${filtered.length}in->${geocodedWithCoords}withCoords(${geocodedNoCoords}failed)-${countryFilterRemoved}country-${invalidGeoRemoved}invalid->${allGeocoded.length}final`,
              preFilterNames: filtered.map(l => l.name).slice(0, 15),
            }
          });
          controller.close();
          return;
        }

        // Determine coverage level and whether to cache
        const gotTier2Or3Results = ocrTextLength > 0 || supadataTextLength > 0;
        const shouldCache = allGeocoded.length >= 1; // Cache any result with locations
        const coveragePasses = isGapFilling ? 2 : 1;
        // Auto gap-fill: on first run with OCR, automatically run a second OCR pass
        // Skip gap-fill if OCR returned 0 chars (all chunks timed out) - retrying immediately won't help
        const ocrCompletelyFailed = needsTier2And3 && ocrTextLength === 0;
        const willAutoGapFill = !isGapFilling && needsTier2And3 && shouldCache && !ocrCompletelyFailed;

        console.log(`Cache decision: ${allGeocoded.length} locations, gotTier2Or3: ${gotTier2Or3Results}, shouldCache: ${shouldCache}, coveragePasses: ${coveragePasses}, willAutoGapFill: ${willAutoGapFill}`);

        if (shouldCache) {
          // Save to cache
          const cacheSaveStart = Date.now();
          await saveResult({
            videoId,
            videoTitle,
            youtubeUrl,
            locations: allGeocoded,
            primaryLocation,
            processedAt: new Date().toISOString(),
            cost: 0,
            processingTime: totalDuration / 1000,
            locationCount: allGeocoded.length,
            coveragePasses,
            ocrTranscript,
            debugLogs: [{
              tier1Locations,
              tier2Locations,
              tier3Locations,
              tier2Used: needsTier2And3,
              tier3Used: needsTier2And3 && !isGapFilling,
              tier3SkippedForGapFilling: isGapFilling,
              isGapFilling,
              totalLocations: allGeocoded.length,
              ocrTextLength,
              supadataTextLength,
              descriptionLength,
              totalDurationMs: totalDuration,
              timestamp: new Date().toISOString(),
            }],
            ocrDebugRuns: needsTier2And3 ? [{
              runNumber: isGapFilling ? 3 : 1,
              ocrTextLength,
              ocrApiDurationMs: ocrApiWait,
              ocrDownloadTimeMs: ocrDownloadTimeMs || undefined,
              ocrTimedOut: ocrTextLength === 0 && needsTier2And3,
              locationsExtracted: tier2Locations,
              locationsAfterGeocode: tier2Locations,
              flyChunkDebug: ocrDebugData || undefined,
              timestamp: new Date().toISOString(),
            }] : [],
            processedBy: userId,
          });
          cacheSaveDuration = Date.now() - cacheSaveStart;
          console.log(`Saved to cache with ${coveragePasses} passes, ${allGeocoded.length} locations in ${(cacheSaveDuration/1000).toFixed(1)}s`);
        } else {
          console.log(`Not caching - no locations found`);
        }

        // Send final complete event
        send({
          type: 'complete',
          locations: allGeocoded,
          videoTitle,
          youtubeUrl,
          primaryLocation,
          locationCount: allGeocoded.length,
          ocrPending: willAutoGapFill, // Tell frontend to keep listening for gap-fill updates
          debug: {
            tier1: {
              duration: `${(tier1Duration / 1000).toFixed(1)}s`,
              durationMs: tier1Duration,
              locationsFound: tier1Locations,
              descriptionLength,
              breakdown: {
                youtubeApiFetch: `${(youtubeApiFetch / 1000).toFixed(1)}s`,
                claudeExtraction: `${(tier1ClaudeExtraction / 1000).toFixed(1)}s`,
              },
            },
            tier2: {
              used: needsTier2And3,
              duration: tier2Duration > 0 ? `${(tier2Duration / 1000).toFixed(1)}s` : 'N/A',
              durationMs: tier2Duration,
              locationsFound: tier2Locations,
              ocrTextLength,
              ocrTimedOut: ocrTextLength === 0 && needsTier2And3,
              ocrChunkDebug: ocrDebugData,
              ocrDownloadTimeMs,
              breakdown: {
                ocrDownloadTime: ocrDownloadTimeMs ? `${(ocrDownloadTimeMs / 1000).toFixed(1)}s` : 'N/A',
                ocrApiWait: `${(ocrApiWait / 1000).toFixed(1)}s`,
                claudeExtraction: `${(tier2ClaudeExtraction / 1000).toFixed(1)}s`,
              },
            },
            tier3: {
              used: needsTier2And3 && !isGapFilling,
              skippedForGapFilling: isGapFilling,
              duration: tier3Duration > 0 ? `${(tier3Duration / 1000).toFixed(1)}s` : 'N/A',
              durationMs: tier3Duration,
              locationsFound: tier3Locations,
              supadataTextLength,
              breakdown: {
                supadataApiWait: `${(supadataApiWait / 1000).toFixed(1)}s`,
                claudeExtraction: `${(tier3ClaudeExtraction / 1000).toFixed(1)}s`,
              },
            },
            other: {
              googlePlacesVerification: `${(googlePlacesVerification / 1000).toFixed(1)}s`,
              geocoding: `${(geocodingDuration / 1000).toFixed(1)}s`,
              cacheSave: `${(cacheSaveDuration / 1000).toFixed(1)}s`,
            },
            total: {
              duration: `${(totalDuration / 1000).toFixed(1)}s`,
              durationMs: totalDuration,
              totalLocations: allGeocoded.length,
              coveragePasses,
              isGapFilling,
              cachedPassesRead: cachedPasses,
              hadCachedResult: !!cachedResult,
              filterPipeline,
              postGeocodePipeline: `${filtered.length}in->${geocodedWithCoords}withCoords(${geocodedNoCoords}failed)-${countryFilterRemoved}country-${invalidGeoRemoved}invalid->${allGeocoded.length}final`,
              videoDurationSeconds,
            },
          }
        });

        // Update Firebase with final results (for progressive loading)
        if (needsTier2And3 || isGapFilling) {
          await saveActiveProcessing({
            videoId,
            videoTitle,
            youtubeUrl,
            locations: allGeocoded,
            primaryLocation,
            ocrPending: willAutoGapFill,
            updatedAt: new Date().toISOString(),
            phase: 'complete',
          });
          console.log(`Progressive loading: Updated Firebase with ${allGeocoded.length} final locations, ocrPending: ${willAutoGapFill}`);
        }

        // Auto gap-fill: run a second OCR pass while stream is still open
        // (Vercel terminates serverless functions after controller.close(), so we must keep stream alive)
        if (willAutoGapFill) {
          const gapFillStartTime = Date.now();
          try {
            console.log(`[AUTO_GAP_FILL] videoId=${videoId}, STARTING. Initial OCR: textLength=${ocrTextLength}, timedOut=${ocrTextLength === 0 && needsTier2And3}, videoDuration=${videoDurationSeconds}s`);
            const gapFillOcrResult = await getGeminiOCR(youtubeUrl, 0, videoDurationSeconds);
            const gapFillOcrDuration = Date.now() - gapFillStartTime;
            const gapFillOcrDebug = gapFillOcrResult && 'ocrDebug' in gapFillOcrResult ? (gapFillOcrResult as { ocrDebug?: Record<string, unknown> }).ocrDebug : null;

            if (gapFillOcrResult && gapFillOcrResult.success && gapFillOcrResult.transcript && gapFillOcrResult.transcript.length > 0) {
              console.log(`[AUTO_GAP_FILL] videoId=${videoId}, OCR returned ${gapFillOcrResult.transcript.length} chars in ${(gapFillOcrDuration/1000).toFixed(1)}s`);

              // Merge flat transcripts for cache storage
              const mergedOcrTranscript = ocrTranscript
                ? `${ocrTranscript} ${gapFillOcrResult.transcript}`.trim()
                : gapFillOcrResult.transcript;

              // Merge timestamp arrays and use structured format for extraction
              const gapFillTimestamps = gapFillOcrResult.textWithTimestamps || [];
              const mergedTimestamps = mergeOcrTimestamps(ocrTimestampsForGapFill, gapFillTimestamps);
              const structuredMergedText = formatOcrSegments(mergedTimestamps);
              const gapFillExtractionInput = structuredMergedText || mergedOcrTranscript;
              console.log(`[AUTO_GAP_FILL] Merged OCR segments: ${ocrTimestampsForGapFill.length} + ${gapFillTimestamps.length} = ${mergedTimestamps.length} unique segments`);

              const gapFillAnalysis = await extractLocations(gapFillExtractionInput, videoTitle, 'ocr');

              if (gapFillAnalysis && gapFillAnalysis.success && gapFillAnalysis.locations && gapFillAnalysis.locations.length > 0) {
                const gapFillOcrTimestamps = gapFillOcrResult.textWithTimestamps || [];
                const gapFillLocationsWithTimestamps = gapFillAnalysis.locations.map(loc => {
                  const location = { ...loc, timestampSource: 'ocr' as const, source: 'ocr' as const };
                  const locNameLower = loc.name.toLowerCase();
                  const candidates = gapFillOcrTimestamps.filter(t => {
                    if (t.timestampSeconds === null) return false;
                    if (videoDurationSeconds > 0 && t.timestampSeconds > videoDurationSeconds) return false;
                    const textLower = t.text.toLowerCase();
                    if (textLower.includes(locNameLower)) return true;
                    if (t.text.length >= 4 && locNameLower.includes(textLower) && t.text.length / loc.name.length >= 0.6) return true;
                    return false;
                  });
                  if (candidates.length > 0) {
                    const scored = candidates.map(t => {
                      const specificity = locNameLower.length / Math.max(t.text.length, 1);
                      const introPenalty = (t.timestampSeconds || 0) < 10 ? -0.5 : 0;
                      const exactBonus = Math.abs(t.text.length - locNameLower.length) < 5 ? 0.3 : 0;
                      return { timestamp: t, score: specificity + introPenalty + exactBonus };
                    });
                    scored.sort((a, b) => b.score - a.score);
                    const best = scored[0].timestamp;
                    location.timestampSeconds = best.timestampSeconds!;
                    location.timestamp = best.timestampFormatted || undefined;
                  } else {
                    location.timestamp = undefined;
                    location.timestampSeconds = undefined;
                  }
                  if (location.timestampSeconds !== undefined && videoDurationSeconds > 0 && location.timestampSeconds > videoDurationSeconds) {
                    location.timestamp = undefined;
                    location.timestampSeconds = undefined;
                  }
                  return location;
                });

                const newLocations = gapFillLocationsWithTimestamps.filter(
                  loc => !allGeocoded.some(existing =>
                    normalizeForFilter(existing.name.toLowerCase()) === normalizeForFilter(loc.name.toLowerCase()) ||
                    isSimilarName(existing.name, loc.name)
                  )
                );

                if (newLocations.length > 0) {
                  console.log(`Auto gap-fill: Found ${newLocations.length} new unique locations`);
                  const gfDeduplicated = deduplicateLocations(newLocations);
                  const gfNoVague = filterVagueLocations(gfDeduplicated);
                  const gfNoOcrVague = filterOcrVagueLocations(gfNoVague);
                  const gfNoBroadCities = filterBroadCityNames(gfNoOcrVague, primaryLocation);
                  const gfValidTimestamps = filterInvalidTimestamps(gfNoBroadCities, videoDurationSeconds);
                  const gfFiltered = filterDuplicateTimestamps(gfValidTimestamps);
                  console.log(`Auto gap-fill filters: ${newLocations.length}->${gfDeduplicated.length}->${gfNoVague.length}->${gfNoOcrVague.length}->${gfNoBroadCities.length}->${gfValidTimestamps.length}->${gfFiltered.length}`);

                  if (gfFiltered.length > 0) {
                    let newGeocoded = await geocodeLocations(gfFiltered, primaryLocation);
                    newGeocoded = filterByCountry(newGeocoded, primaryLocation, videoTitle);
                    newGeocoded = filterInvalidGeocodes(newGeocoded);
                    const existingPlaceIds = new Set(allGeocoded.filter(l => l.placeId).map(l => l.placeId));
                    newGeocoded = newGeocoded.filter(l => !l.placeId || !existingPlaceIds.has(l.placeId));

                    if (newGeocoded.length > 0) {
                      const mergedLocations = [...allGeocoded, ...newGeocoded];
                      const gapFillTotalDuration = Date.now() - gapFillStartTime;
                      console.log(`[AUTO_GAP_FILL] videoId=${videoId}, COMPLETE in ${(gapFillTotalDuration/1000).toFixed(1)}s. New: ${newGeocoded.length}. Total: ${allGeocoded.length} -> ${mergedLocations.length}`);

                      // Send location_update via SSE (frontend merges into sessionStorage)
                      send({
                        type: 'location_update',
                        newLocations: newGeocoded,
                        totalLocationCount: mergedLocations.length,
                        gapFillDebug: {
                          ocrDurationMs: gapFillOcrDuration,
                          ocrTextLength: gapFillOcrResult.transcript?.length ?? 0,
                          totalDurationMs: gapFillTotalDuration,
                          newLocationsFound: newGeocoded.length,
                          flyChunks: gapFillOcrDebug,
                        },
                      });

                      // Update Firebase (results page picks up via realtime listener)
                      await saveActiveProcessing({
                        videoId, videoTitle, youtubeUrl,
                        locations: mergedLocations, primaryLocation,
                        ocrPending: false,
                        updatedAt: new Date().toISOString(),
                        phase: 'complete',
                      });

                      await saveResult({
                        videoId, videoTitle, youtubeUrl,
                        locations: mergedLocations, primaryLocation,
                        processedAt: new Date().toISOString(),
                        cost: 0,
                        processingTime: (Date.now() - totalStartTime) / 1000,
                        locationCount: mergedLocations.length,
                        coveragePasses: 2,
                        ocrTranscript: mergedOcrTranscript,
                        debugLogs: [{ autoGapFill: true, newLocationsFound: newGeocoded.length, totalLocations: mergedLocations.length, timestamp: new Date().toISOString() }],
                        ocrDebugRuns: [{
                          runNumber: 2,
                          ocrTextLength: gapFillOcrResult.transcript?.length ?? 0,
                          ocrApiDurationMs: gapFillOcrDuration,
                          ocrTimedOut: false,
                          locationsExtracted: gapFillAnalysis.locations?.length ?? 0,
                          locationsAfterGeocode: newGeocoded.length,
                          flyChunkDebug: gapFillOcrDebug || undefined,
                          timestamp: new Date().toISOString(),
                        }],
                        processedBy: userId,
                      });
                      console.log(`[AUTO_GAP_FILL] videoId=${videoId}, cache updated: ${mergedLocations.length} locations, coveragePasses: 2`);
                    } else {
                      console.log(`[AUTO_GAP_FILL] videoId=${videoId}, DONE (no new after geocode/filter) in ${((Date.now()-gapFillStartTime)/1000).toFixed(1)}s`);
                      await markGapFillDone(videoId, videoTitle, youtubeUrl, allGeocoded, primaryLocation, ocrTranscript, totalStartTime, userId);
                    }
                  } else {
                    console.log(`[AUTO_GAP_FILL] videoId=${videoId}, DONE (all filtered out) in ${((Date.now()-gapFillStartTime)/1000).toFixed(1)}s`);
                    await markGapFillDone(videoId, videoTitle, youtubeUrl, allGeocoded, primaryLocation, ocrTranscript, totalStartTime, userId);
                  }
                } else {
                  console.log(`[AUTO_GAP_FILL] videoId=${videoId}, DONE (no unique locations) in ${((Date.now()-gapFillStartTime)/1000).toFixed(1)}s`);
                  await markGapFillDone(videoId, videoTitle, youtubeUrl, allGeocoded, primaryLocation, ocrTranscript, totalStartTime, userId);
                }
              } else {
                console.log(`[AUTO_GAP_FILL] videoId=${videoId}, DONE (Gemini extraction failed) in ${((Date.now()-gapFillStartTime)/1000).toFixed(1)}s`);
                await markGapFillDone(videoId, videoTitle, youtubeUrl, allGeocoded, primaryLocation, ocrTranscript, totalStartTime, userId);
              }
            } else {
              console.log(`[AUTO_GAP_FILL] videoId=${videoId}, DONE (OCR failed/empty) in ${((Date.now()-gapFillStartTime)/1000).toFixed(1)}s, textLength=${gapFillOcrResult?.transcript?.length ?? 0}`);
              await markGapFillDone(videoId, videoTitle, youtubeUrl, allGeocoded, primaryLocation, ocrTranscript, totalStartTime, userId);
            }
          } catch (err) {
            console.error(`[AUTO_GAP_FILL] videoId=${videoId}, ERROR in ${((Date.now()-gapFillStartTime)/1000).toFixed(1)}s:`, err);
            try {
              await saveActiveProcessing({
                videoId, videoTitle, youtubeUrl, locations: allGeocoded, primaryLocation,
                ocrPending: false, updatedAt: new Date().toISOString(), phase: 'complete',
              });
            } catch (e) { console.error('Failed to update activeProcessing after gap-fill error:', e); }
          }
        }

        // Clean up activeProcessing after delay
        // If auto gap-fill ran, it already completed by now - safe to clean up after short buffer
        // If no gap-fill, clean up after 30s (enough time for frontend to pick up data)
        if (needsTier2And3 && !isGapFilling) {
          const cleanupDelay = willAutoGapFill ? 10000 : 30000;
          setTimeout(async () => {
            try { await deleteActiveProcessing(videoId); } catch (e) { /* ignore */ }
          }, cleanupDelay);
        }

        controller.close();
      } catch (error: unknown) {
        console.error('Processing error:', error);
        const err = error as { message?: string };
        send({ type: 'error', error: err.message || 'An error occurred while processing the video' });
        controller.close();
      }
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}
