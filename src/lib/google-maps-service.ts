import axios from 'axios';
import { Location } from './types';

const GEOCODING_API_URL = 'https://maps.googleapis.com/maps/api/geocode/json';
const PLACES_SEARCH_URL = 'https://maps.googleapis.com/maps/api/place/textsearch/json';

// Place types that indicate a specific venue (not a neighborhood/area)
const SPECIFIC_VENUE_TYPES = [
  'restaurant', 'food', 'cafe', 'bar', 'bakery', 'meal_takeaway', 'meal_delivery',
  'tourist_attraction', 'museum', 'art_gallery', 'aquarium', 'zoo',
  'amusement_park', 'park', 'night_club', 'casino',
  'lodging', 'hotel', 'motel', 'campground',
  'shopping_mall', 'store', 'clothing_store', 'jewelry_store', 'shoe_store',
  'spa', 'gym', 'stadium', 'movie_theater', 'church', 'temple', 'mosque',
  'point_of_interest', 'establishment'
];

// Place types that indicate a broad area (not a specific venue)
const BROAD_AREA_TYPES = [
  'locality', 'sublocality', 'neighborhood', 'administrative_area_level_1',
  'administrative_area_level_2', 'administrative_area_level_3', 'administrative_area_level_4',
  'country', 'postal_code', 'route', 'political', 'colloquial_area'
];

function getApiKey(): string {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;

  if (!apiKey) {
    throw new Error('Google Maps API key not configured. Please set GOOGLE_MAPS_API_KEY in your environment variables');
  }

  return apiKey;
}

// Quick check if a location is a specific venue (restaurant, attraction, etc.) vs a broad area
export async function isSpecificVenue(
  locationName: string,
  contextLocation?: string
): Promise<boolean> {
  try {
    const apiKey = getApiKey();

    let searchQuery = locationName;
    if (contextLocation && !locationName.includes(',')) {
      searchQuery = `${locationName}, ${contextLocation}`;
    }

    const response = await axios.get(PLACES_SEARCH_URL, {
      params: {
        query: searchQuery,
        key: apiKey,
      },
    });

    if (response.data.status === 'OK' && response.data.results.length > 0) {
      const result = response.data.results[0];
      const types: string[] = result.types || [];

      // Check if any type indicates a broad area
      const isBroadArea = types.some(type => BROAD_AREA_TYPES.includes(type));

      // Check if any type indicates a specific venue
      const isVenue = types.some(type => SPECIFIC_VENUE_TYPES.includes(type));

      // It's specific if it's a venue and NOT primarily a broad area
      // (some venues might also have 'political' or 'locality' as secondary types)
      const isSpecific = isVenue && !types.slice(0, 2).some(type => BROAD_AREA_TYPES.includes(type));

      console.log(`Venue check "${locationName}": types=${types.slice(0, 3).join(',')} -> ${isSpecific ? 'SPECIFIC' : 'BROAD'}`);
      return isSpecific;
    }

    return false;
  } catch (error) {
    console.error(`Error checking venue "${locationName}":`, error);
    return false;
  }
}

// Verify multiple locations and count how many are specific venues
export async function countSpecificVenues(
  locations: { name: string; category?: string }[],
  contextLocation?: string
): Promise<number> {
  let count = 0;

  // Process in parallel with a small batch size to avoid rate limits
  const batchSize = 5;
  for (let i = 0; i < locations.length; i += batchSize) {
    const batch = locations.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(loc => isSpecificVenue(loc.name, contextLocation))
    );
    count += results.filter(Boolean).length;

    // Small delay between batches
    if (i + batchSize < locations.length) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  return count;
}

// Check if a Google Places result name is a plausible match for the input name
// Prevents false matches like "Topologie" → "TopologyTravel 真程旅行社"
function isPlausibleNameMatch(inputName: string, resultName: string): boolean {
  const input = inputName.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const result = resultName.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();

  // Exact match
  if (input === result) return true;

  // One contains the other
  if (input.includes(result) || result.includes(input)) return true;

  // Check word overlap: at least one significant word from input appears in result
  const inputWords = input.split(/\s+/).filter(w => w.length >= 3);
  const resultWords = result.split(/\s+/).filter(w => w.length >= 3);

  // If any input word exactly matches a result word, it's plausible
  for (const iw of inputWords) {
    for (const rw of resultWords) {
      if (iw === rw) return true;
    }
  }

  // Check if the primary word (first long word) of each name starts the same way
  // but only accept if one is a clear prefix of the other (not just a shared root)
  const inputPrimary = inputWords[0] || input;
  const resultPrimary = resultWords[0] || result;
  if (inputPrimary.length >= 4 && resultPrimary.length >= 4) {
    if (inputPrimary.startsWith(resultPrimary) || resultPrimary.startsWith(inputPrimary)) {
      // Only accept prefix match if the shorter name is at least 80% of the longer
      const shorter = Math.min(inputPrimary.length, resultPrimary.length);
      const longer = Math.max(inputPrimary.length, resultPrimary.length);
      if (shorter / longer >= 0.8) return true;
    }
  }

  return false;
}

// Search for a place using Google Places API to get the correct name
export async function searchPlace(
  locationName: string,
  contextLocation?: string
): Promise<{ name?: string; coordinates?: { lat: number; lng: number }; address?: string; placeId?: string } | null> {
  try {
    const apiKey = getApiKey();

    // Skip adding context if it's too broad
    const broadContextPatterns = /multi.?country|europe|asia|africa|america|worldwide|global/i;
    const isBroadContext = contextLocation && broadContextPatterns.test(contextLocation);

    let searchQuery = locationName;
    if (contextLocation && !isBroadContext && !locationName.includes(',')) {
      searchQuery = `${locationName}, ${contextLocation}`;
    }

    console.log(`Places search: "${searchQuery}"...`);

    const response = await axios.get(PLACES_SEARCH_URL, {
      params: {
        query: searchQuery,
        key: apiKey,
      },
    });

    if (response.data.status === 'OK' && response.data.results.length > 0) {
      const result = response.data.results[0];
      const correctedName = result.name;
      const coordinates = result.geometry?.location;
      const address = result.formatted_address;
      const placeId = result.place_id;

      // Check if Google's result name is a plausible match for our input
      // Reject if the names are too different (e.g., "Topologie" → "TopologyTravel 真程旅行社")
      if (correctedName && !isPlausibleNameMatch(locationName, correctedName)) {
        console.log(`Rejected Places result: "${locationName}" → "${correctedName}" (name too different)`);
        return null;
      }

      // Log if name was corrected (pronunciation fix)
      if (correctedName && correctedName.toLowerCase() !== locationName.toLowerCase()) {
        console.log(`Name corrected: "${locationName}" -> "${correctedName}"`);
      }

      return {
        name: correctedName,
        coordinates: coordinates ? { lat: coordinates.lat, lng: coordinates.lng } : undefined,
        address,
        placeId,
      };
    }

    if (response.data.status === 'ZERO_RESULTS') {
      console.log(`No places found for "${searchQuery}"`);
    }

    return null;
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error(`Error searching place "${locationName}":`, err.message);
    return null;
  }
}

export async function geocodeLocation(
  locationName: string,
  contextLocation?: string
): Promise<{ coordinates?: { lat: number; lng: number }; address?: string } | null> {
  try {
    const apiKey = getApiKey();

    // Skip adding context if it's too broad (multi-country, continent, etc.)
    const broadContextPatterns = /multi.?country|europe|asia|africa|america|worldwide|global/i;
    const isBroadContext = contextLocation && broadContextPatterns.test(contextLocation);

    let searchQuery = locationName;
    if (contextLocation && !isBroadContext && !locationName.includes(',')) {
      searchQuery = `${locationName}, ${contextLocation}`;
    }

    console.log(`Geocoding: "${searchQuery}"...`);

    const response = await axios.get(GEOCODING_API_URL, {
      params: {
        address: searchQuery,
        key: apiKey,
      },
    });

    if (response.data.status === 'OK' && response.data.results.length > 0) {
      const result = response.data.results[0];
      console.log(`Geocoded "${locationName}" to ${result.formatted_address}`);
      return {
        coordinates: result.geometry.location,
        address: result.formatted_address,
      };
    }

    if (response.data.status === 'REQUEST_DENIED') {
      console.error(`Geocoding API REQUEST_DENIED: ${response.data.error_message}`);
    } else if (response.data.status === 'ZERO_RESULTS') {
      console.log(`No results found for "${locationName}"`);
    }

    return null;
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error(`Error geocoding location "${locationName}":`, err.message);
    return null;
  }
}

// Extract city name from a geocoded address for better area grouping
// e.g., "123 Main St, Khlong Toei Nuea, Bangkok 10110, Thailand" -> "Bangkok"
function extractCityFromAddress(address: string | undefined): string | null {
  if (!address) return null;

  // Known major cities to look for in addresses
  const majorCities = [
    'Bangkok', 'Chiang Mai', 'Phuket', 'Pattaya', 'Krabi', 'Chiang Rai',
    'Tokyo', 'Kyoto', 'Osaka', 'Yokohama', 'Nagoya', 'Sapporo', 'Fukuoka',
    'Paris', 'Lyon', 'Marseille', 'Nice', 'Bordeaux',
    'London', 'Manchester', 'Birmingham', 'Edinburgh', 'Glasgow',
    'Rome', 'Milan', 'Florence', 'Venice', 'Naples',
    'Barcelona', 'Madrid', 'Seville', 'Valencia', 'Bilbao',
    'New York', 'Los Angeles', 'Chicago', 'San Francisco', 'Miami', 'Las Vegas',
    'Singapore', 'Hong Kong', 'Seoul', 'Taipei', 'Manila', 'Hanoi', 'Ho Chi Minh City',
    'Bali', 'Jakarta', 'Kuala Lumpur', 'Sydney', 'Melbourne',
    'Dubai', 'Abu Dhabi', 'Doha',
  ];

  for (const city of majorCities) {
    if (address.includes(city)) {
      return city;
    }
  }

  return null;
}

// Check if an area name is too specific (sub-district level) and should be replaced with city
function shouldNormalizeArea(areaName: string | undefined, city: string | null): boolean {
  if (!areaName || !city) return false;

  // If area is the same as city, no need to normalize
  if (areaName.toLowerCase() === city.toLowerCase()) return false;

  // Known sub-districts/neighborhoods that should be grouped under their city
  // These are areas that most travelers wouldn't recognize
  const subDistrictPatterns = [
    // Bangkok sub-districts
    /khlong\s*toei/i, /watthana/i, /pathum\s*wan/i, /bang\s*rak/i, /din\s*daeng/i,
    /ratchathewi/i, /phaya\s*thai/i, /chatuchak/i, /lat\s*phrao/i, /huai\s*khwang/i,
    // Chiang Mai sub-districts/areas
    /old\s*city/i, /old\s*town/i, /nimman/i, /nimmanhaemin/i, /chang\s*phueak/i,
    /phra\s*sing/i, /hai\s*ya/i, /suthep/i, /mueang/i,
    // Generic patterns that indicate sub-district level
    /nuea$/i, /tai$/i, /nua$/i,  // Thai directional suffixes
  ];

  for (const pattern of subDistrictPatterns) {
    if (pattern.test(areaName)) {
      return true;
    }
  }

  return false;
}

export async function geocodeLocations(
  locations: Location[],
  primaryLocation?: string,
  onProgress?: (current: number, total: number) => void
): Promise<Location[]> {
  console.log(`Starting location verification for ${locations.length} locations...`);
  if (primaryLocation) {
    console.log(`Using primary location context: ${primaryLocation}`);
  }

  const geocodedLocations: Location[] = [];

  for (let i = 0; i < locations.length; i++) {
    const location = locations[i];

    if (onProgress) {
      onProgress(i + 1, locations.length);
    }

    try {
      // Use location's area for context if available, otherwise fall back to primaryLocation
      const contextLocation = location.area || primaryLocation;

      // Use Places API to search and verify the name (fixes pronunciation errors)
      const placeResult = await searchPlace(location.name, contextLocation);

      if (placeResult) {
        // Extract city from address and normalize area if needed
        const city = extractCityFromAddress(placeResult.address);
        let normalizedArea = location.area;

        if (city && shouldNormalizeArea(location.area, city)) {
          console.log(`Normalizing area: "${location.area}" -> "${city}" for ${location.name}`);
          normalizedArea = city;
        }

        geocodedLocations.push({
          ...location,
          // Use the corrected name from Google Places if available
          name: placeResult.name || location.name,
          coordinates: placeResult.coordinates,
          address: placeResult.address,
          placeId: placeResult.placeId,
          area: normalizedArea ?? location.area,
        });
      } else {
        // Fall back to geocoding if Places API doesn't find it
        const geocoded = await geocodeLocation(location.name, contextLocation);
        if (geocoded) {
          // Extract city from address and normalize area if needed
          const city = extractCityFromAddress(geocoded.address);
          let normalizedArea = location.area;

          if (city && shouldNormalizeArea(location.area, city)) {
            console.log(`Normalizing area: "${location.area}" -> "${city}" for ${location.name}`);
            normalizedArea = city;
          }

          geocodedLocations.push({
            ...location,
            coordinates: geocoded.coordinates,
            address: geocoded.address,
            area: normalizedArea ?? location.area,
          });
        } else {
          geocodedLocations.push({
            ...location,
            coordinates: undefined,
            address: undefined,
          });
        }
      }

      // Small delay to avoid rate limiting
      await new Promise((resolve) => setTimeout(resolve, 200));
    } catch (error) {
      console.error(`Error processing location "${location.name}":`, error);
      geocodedLocations.push({
        ...location,
        coordinates: undefined,
        address: undefined,
      });
    }
  }

  console.log(`Location verification complete: ${geocodedLocations.filter(l => l.coordinates).length}/${locations.length} succeeded`);
  return geocodedLocations;
}

export function createGoogleMapsUrl(location: Location, primaryLocation?: string): string {
  // Build search query with area for more precise results
  // e.g., "Louis Vuitton, Opéra, Paris, France" instead of just "Louis Vuitton, Paris, France"
  let searchQuery = location.name;

  // Add area if available (e.g., "Opéra", "Ginza")
  if (location.area && !location.name.toLowerCase().includes(location.area.toLowerCase())) {
    searchQuery = `${searchQuery}, ${location.area}`;
  }

  // Add primary location if available (e.g., "Paris, France")
  if (primaryLocation && !searchQuery.toLowerCase().includes(primaryLocation.toLowerCase())) {
    searchQuery = `${searchQuery}, ${primaryLocation}`;
  }

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(searchQuery)}`;
}
