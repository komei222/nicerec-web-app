import { GoogleGenerativeAI } from '@google/generative-ai';
import { AnalysisResult, Location } from './types';

let client: GoogleGenerativeAI | null = null;

function getClient(): GoogleGenerativeAI {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      throw new Error('Gemini API key not configured. Please set GEMINI_API_KEY in your environment variables');
    }

    client = new GoogleGenerativeAI(apiKey);
  }

  return client;
}

// Source type for different extraction tiers
export type ExtractionSource = 'description' | 'ocr' | 'captions';

// Build source-specific instructions for the prompt
function getSourceInstructions(source: ExtractionSource): string {
  switch (source) {
    case 'description':
      return `SOURCE TYPE: Video Description
This text is from the video's description box. It may contain:
- Place names the creator listed
- Timestamps with location names (e.g., "2:30 Restaurant Name")
- Affiliate links and discount codes (IGNORE these)
- Social media handles (IGNORE these)

The description is written by the creator, so names are usually spelled correctly.
Extract timestamps directly if they appear in format like "2:30 Place Name" or "02:30 - Place Name".`;

    case 'ocr':
      return `SOURCE TYPE: Video Frame Text (OCR)
This text was extracted from video frames using OCR. It includes ALL visible text from the video frames.

CRITICAL OCR-SPECIFIC RULES:
- This text contains EVERYTHING visible on screen: store signs, street signs, menus, subtitles, overlays, ads, and BACKGROUND signage
- ONLY extract a location if it appears to be a place the creator INTENTIONALLY visited or showed
- Do NOT extract brands/restaurants visible in the BACKGROUND (e.g., a McDonald's sign visible behind someone at the Spanish Steps is NOT a visit to McDonald's)
- Signs that appear briefly or in the background are likely NOT places they visited
- Text from menus, receipts, or close-up shots of a place IS a good signal they visited it
- Text that appears multiple times or prominently is more likely to be an actual visited location
- When uncertain whether text refers to a visited location or background signage, SKIP IT
- Prefer to extract FEWER locations with HIGH confidence over many uncertain ones
- Do NOT extract neighborhood/district/city names that appear as text overlays (e.g., "Shibuya", "Gangnam", "Seongsu-dong")
- Do NOT extract chain stores or supermarkets visible in passing: Kaufland, Big C, Tesco, Carrefour, Walmart, etc.
- Do NOT extract gyms, banks, or other non-travel services visible in the background`;

    case 'captions':
      return `SOURCE TYPE: Auto-Generated Captions/Transcript
This text is from YouTube's auto-generated captions or subtitles.

CAPTION-SPECIFIC RULES:
- Auto-captions frequently misspell proper nouns and location names
- Use your knowledge to CORRECT likely misspellings (e.g., "sensoji" → "Sensō-ji", "shaalan" → "Chez Alain")
- Timestamps in format [MM:SS] indicate when the text was spoken
- Extract the timestamp where they ARRIVE at or ARE AT a place, not where they mention planning to go
- Captions capture what the creator SAYS, so "we're at X" or "this is X" are strong signals
- "I recommend X" or "you should visit X" without them being there is NOT a visit`;
  }
}

// Auto-correct category based on location name keywords
function correctCategory(name: string, category: string): string {
  const lowerName = name.toLowerCase();

  // Food keywords in the name should override other categories
  const foodKeywords = [
    'restaurant', 'ristorante', 'trattoria', 'osteria', 'pizzeria', 'pizza',
    'cafe', 'café', 'coffee', 'bakery', 'boulangerie', 'pâtisserie', 'patisserie',
    'bar ', 'pub ', 'bistro', 'brasserie', 'tavern', 'taverna',
    'ramen', 'sushi', 'izakaya', 'yakiniku', 'udon', 'soba', 'tempura',
    'gelateria', 'gelato', 'forno', 'panificio',
    'food', 'kitchen', 'diner', 'grill', 'bbq',
    'dim sum', 'noodle', 'dumpling', 'wonton',
    'tea house', 'teahouse', 'bubble tea', 'boba',
  ];

  // Attraction keywords
  const attractionKeywords = [
    'museum', 'gallery', 'castle', 'palace', 'cathedral', 'basilica', 'church',
    'temple', 'shrine', 'mosque', 'monastery',
    'colosseum', 'coliseum', 'tower', 'bridge', 'gate', 'steps', 'fountain',
    'park', 'garden', 'zoo', 'aquarium',
    'ruins', 'archaeological', 'monument', 'memorial', 'statue',
  ];

  // Shopping keywords
  const shoppingKeywords = [
    'market', 'mercato', 'marché', 'bazaar', 'souk',
    'mall', 'department store', 'outlet',
    'boutique', 'shop', 'store',
  ];

  // Check food first (most commonly miscategorized)
  if (foodKeywords.some(kw => lowerName.includes(kw))) {
    if (category.toLowerCase() !== 'food') {
      console.log(`Category corrected: "${name}" from "${category}" to "Food" (name contains food keyword)`);
      return 'Food';
    }
  }

  // Check attraction
  if (attractionKeywords.some(kw => lowerName.includes(kw))) {
    if (!['attraction', 'viewpoint', 'museum'].includes(category.toLowerCase())) {
      console.log(`Category corrected: "${name}" from "${category}" to "Attraction" (name contains attraction keyword)`);
      return 'Attraction';
    }
  }

  // Check shopping (but not if it's food-related like "food market")
  if (shoppingKeywords.some(kw => lowerName.includes(kw))) {
    const isFoodRelated = foodKeywords.some(kw => lowerName.includes(kw));
    if (!isFoodRelated && !['shopping', 'market'].includes(category.toLowerCase())) {
      console.log(`Category corrected: "${name}" from "${category}" to "Shopping" (name contains shopping keyword)`);
      return 'Shopping';
    }
  }

  return category;
}

// Normalize primaryLocation for regions that should NOT have ", China" suffix
function normalizePrimaryLocation(location: string): string {
  const standaloneRegions: Record<string, string> = {
    'hong kong, china': 'Hong Kong',
    'macau, china': 'Macau',
    'macao, china': 'Macau',
  };
  const lower = location.toLowerCase().trim();
  return standaloneRegions[lower] || location;
}

export async function extractLocations(
  transcript: string,
  videoTitle: string,
  source: ExtractionSource = 'description'
): Promise<AnalysisResult> {
  try {
    console.log(`Calling Gemini API to extract locations (source: ${source})...`);
    const genAI = getClient();
    const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

    const sourceInstructions = getSourceInstructions(source);
    const confidenceInstruction = source === 'ocr'
      ? `6. "confidence" - Rate 1-5 how confident you are this is a real visited location:
   5 = Name clearly shown on storefront/sign they entered, or close-up of menu/receipt
   4 = Name spoken by creator while at the location, or prominent signage they focused on
   3 = Name visible in multiple frames or mentioned in context of visiting
   2 = Name appears briefly or could be background signage
   1 = Uncertain - partial text, could be anything
   ONLY include locations with confidence 3 or higher.`
      : '';

    const confidenceField = source === 'ocr'
      ? `      "confidence": 3-5`
      : '';

    const prompt = `You are analyzing a YouTube travel video to extract locations the creator ACTUALLY VISITED and showed in the video.

Video Title: ${videoTitle}

${sourceInstructions}

Content:
${transcript}

FIRST, identify the PRIMARY LOCATION (city and country) from the video title. For example:
- "24 hours in Manila" -> "Manila, Philippines"
- "Tokyo food guide" -> "Tokyo, Japan"
- "Things to do in Paris" -> "Paris, France"
- "Hong Kong food tour" -> "Hong Kong" (NOT "Hong Kong, China" — Hong Kong is a standalone region)
- "Exploring Macau" -> "Macau" (NOT "Macau, China" — Macau is a standalone region)
- "Singapore travel vlog" -> "Singapore" (city-state, no country needed)

CRITICAL: ONLY EXTRACT PLACES THEY ARE CURRENTLY AT
Look for language that indicates they are CURRENTLY at a location:
✅ INCLUDE these phrases: "we are here at", "we're at", "this is", "we came to", "we stopped by", "we're eating at", "we found", "we visited", "I'm at", "arrived at"
❌ EXCLUDE these phrases: "tomorrow we're going to", "we're planning to visit", "you should check out", "next time I want to go to", "we didn't have time for", "unfortunately we missed"

Also EXCLUDE:
- Intro/outro mentions ("welcome to my Tokyo vlog" - Tokyo is not a specific place to extract)
- Generic brand mentions without visiting ("I love Uniqlo" - unless they're actually at a Uniqlo store)
- Recommendations from others that weren't visited ("my friend said to try X" - unless they actually went)
- International chain restaurants/fast food visible in background (McDonald's, Starbucks, KFC, etc.) UNLESS the creator specifically enters and shows the location

Extract locations they ACTUALLY VISITED with SPECIFIC NAMES:
- Restaurants, cafes, food stalls (extract ALL named food places - this is critical!)
- Tourist attractions and landmarks
- Hotels and accommodations
- Viewpoints and scenic spots
- Shopping stores, markets, and streets
- Temples, shrines, museums

DO NOT EXTRACT:
- City names, town names, or country names as standalone locations (e.g., "Nice", "Cannes", "Paris", "Tokyo", "Bangkok", "Seoul", "Osaka", "Antibes", "Mons"). These are too broad - only extract SPECIFIC venues, restaurants, landmarks, or establishments WITHIN a city. The city/town name belongs in the "area" or "primaryLocation" fields, NOT as a location entry.
- Generic services: car dealers, auto shops, gas stations, ATMs, banks, hospitals, pharmacies, laundromats
- Airports (unless specifically touring the airport)
- Their own hotel room (unless reviewing the hotel)
- Transportation (trains, buses, taxis)
- Background signage or brands that happen to be visible but weren't visited

For each location, provide:
1. The CORRECT name - YouTube auto-captions often have pronunciation errors. Use your knowledge to correct them:
   - "Shaalan" or "Shalan" in Paris → likely "Chez Alain" (French restaurant naming)
   - "Sensoji" → "Sensō-ji" (correct Japanese romanization)
   - Always prefer the standard spelling used by the actual establishment
2. A category - MUST match the type of establishment:
   - "Food" for ALL restaurants, cafes, bars, bakeries, gelaterias, food stalls, pizzerias, trattorias, ristorantes
   - "Attraction" for landmarks, monuments, viewpoints, parks, historical sites
   - "Shopping" for stores, markets, malls, boutiques
   - "Hotel" ONLY for actual hotels/accommodations the creator stayed at
   - "Museum" for museums and galleries
   IMPORTANT: If the name contains words like "restaurant", "ristorante", "pizzeria", "cafe", "bar", "bakery", "gelato", "forno" → category MUST be "Food"
3. Concise notes (one sentence) - describe what the place IS, in this priority order:
   A) BEST: Use your own knowledge - facts about the place (type, history, specialty, famous for)
      - "Historic Shinto shrine founded in 725 AD"
      - "Popular conveyor belt sushi chain with 150+ locations"
      - "Traditional ramen shop known for rich tonkotsu broth"
   B) FALLBACK: If you don't know the place, describe it based on context from the source text (what type of food, what they serve, what kind of shop)
      - "Yakiniku restaurant serving premium wagyu cuts"
      - "Cozy cafe with matcha desserts"
      - "Vintage clothing store"
   C) If neither A nor B is possible, set notes to null. Prefer null over a vague description.
   CRITICAL: NEVER mention the video, creator, vlogger, YouTuber, or what they did
   - BAD: "A shrine the creator visited" (mentions creator - WRONG)
   - BAD: "Place where they tried amazing food" (mentions "they" - WRONG)
   - BAD: "Restaurant featured in the video" (mentions video - WRONG)
   - BAD: "Spot the vlogger recommended" (mentions vlogger - WRONG)
   - BAD: "Likely a cafe, name contains coffee" (guessing from name - WRONG)
   CRITICAL: NEVER just restate the location, address, or neighborhood. The area field already captures that.
   - BAD: "Restaurant on Silom Soi 20" (just restates address - WRONG, use null)
   - BAD: "Shopping mall near Siam BTS station" (just restates location - WRONG, use null)
   - BAD: "Budget hotel on Suan Phlu road" (just restates address - WRONG, use null)
   - BAD: "Massage parlor in the Suan Phlu area" (just restates area - WRONG, use null)
   - BAD: "Spa near Khao San Road area" (just restates area - WRONG, use null)
   - BAD: "Bike rental shop for exploring the city" (too generic - WRONG, use null)
   - GOOD: "Famous for garlic pepper pork and Thai-Chinese breakfast" (specific and useful)
   - GOOD: "Known for handmade soufflé pancakes" (tells you what's special)
   The description should tell readers something they couldn't guess from the name and category alone.
4. "area" field - the SPECIFIC neighborhood/district (NOT the city):
   - In Tokyo: Shibuya, Shinjuku, Ginza, Asakusa, Harajuku, Daikanyama, Omotesando, etc.
   - NEVER use "Tokyo" as an area - always use the specific neighborhood
   - Use your knowledge to determine the correct neighborhood
5. "timestamp" - extract from the [MM:SS] prefix where they ARRIVE at or ARE AT this place (not when they mention planning to go). ONLY include a timestamp if you can find it in the source text. If no timestamp is present, use null. NEVER guess or fabricate timestamps.
${confidenceInstruction}

CRITICAL: DEDUPLICATION
- If the same place appears multiple times (different timestamps), keep ONLY THE LAST mention (later timestamps are more accurate as they show the actual visit)
- Watch for phonetic duplicates (e.g., "Chez Alain" and "Shaalan") - keep only the correct spelling

CRITICAL: AMBIGUOUS TEXT
- Do NOT identify a location from partial or ambiguous text on signs (e.g., "art and coffee" is NOT "Turret Coffee")
- Only extract a location if the name is clearly visible, spoken, or unambiguously identifiable
- If text is vague or could match multiple places, skip it rather than guess

CRITICAL: AREA ASSIGNMENT
- ALWAYS assign a SPECIFIC neighborhood, not the city name
- "Tokyo" is NOT a valid area - use Shibuya, Shinjuku, Asakusa, etc.
- Use your knowledge of the city's geography to determine the correct area
- Only use null if you genuinely cannot determine the neighborhood

Return the results as a JSON object in this exact format:
{
  "primaryLocation": "City, Country",
  "locations": [
    {
      "name": "Correct Location Name",
      "category": "Food/Attraction/Shopping/Hotel/Viewpoint",
      "notes": "Brief description of what this place is",
      "area": "Specific Neighborhood Name (never the city name)",
      "timestamp": "MM:SS or null"${confidenceField ? ',\n' + confidenceField : ''}
    }
  ]
}

IMPORTANT:
- Only extract places they ACTUALLY VISITED (not planned, mentioned, or recommended by others)
- CORRECT pronunciation errors in names
- Area must be a NEIGHBORHOOD, not a city
- Notes: use your knowledge first, then video context as fallback, null as last resort
- Notes must NEVER reference the video, creator, vlogger, or what they experienced
- NEVER guess from the name alone (e.g. "likely a cafe" or "name contains terrace" is WRONG)
- Keep notes concise (one sentence)
- NEVER fabricate timestamps - only include if found in source text

Return ONLY the JSON object with primaryLocation and locations array, no additional text`;

    console.log(`Sending ${transcript.length} characters to Gemini (source: ${source})...`);

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const responseText = response.text();

    console.log(`Received response from Gemini (source: ${source})`);

    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Failed to parse locations from Gemini response');
    }

    const parsedResult = JSON.parse(jsonMatch[0]);
    const rawLocations = parsedResult.locations || [];
    const primaryLocation: string = normalizePrimaryLocation(parsedResult.primaryLocation || '');

    // Process locations and convert timestamps to seconds
    const locations: Location[] = rawLocations.map((loc: Location & { timestamp?: string; confidence?: number }) => {
      // For OCR source, filter out low-confidence results
      if (source === 'ocr' && loc.confidence !== undefined && loc.confidence < 3) {
        console.log(`Filtered low-confidence OCR location: "${loc.name}" (confidence: ${loc.confidence})`);
        return null;
      }

      const location: Location = {
        name: loc.name,
        category: correctCategory(loc.name, loc.category || 'Attraction'),
        notes: loc.notes,
        area: loc.area,
      };

      // Parse timestamp if present (formats: "2:30", "1:15:00", "02:30")
      if (loc.timestamp && loc.timestamp !== 'null') {
        location.timestamp = loc.timestamp;
        const parts = loc.timestamp.split(':').map(Number);
        if (parts.length === 2) {
          // MM:SS
          location.timestampSeconds = parts[0] * 60 + parts[1];
        } else if (parts.length === 3) {
          // HH:MM:SS
          location.timestampSeconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
      }

      return location;
    }).filter((loc: Location | null): loc is Location => loc !== null);

    // Deduplicate locations by name (case-insensitive), keeping the last occurrence
    // Later timestamps are more accurate as they represent the actual visit
    const deduped = new Map<string, Location>();
    for (const loc of locations) {
      const key = loc.name.toLowerCase().trim();
      deduped.set(key, loc);
    }
    const dedupedLocations = Array.from(deduped.values());

    if (dedupedLocations.length < locations.length) {
      console.log(`Deduplicated ${locations.length} → ${dedupedLocations.length} locations`);
    }

    console.log(`Extracted ${dedupedLocations.length} locations from Gemini response (source: ${source})`);
    if (primaryLocation) {
      console.log(`Primary location identified: ${primaryLocation}`);
    }

    return {
      success: true,
      locations: dedupedLocations,
      primaryLocation,
    };
  } catch (error: unknown) {
    console.error('Error analyzing transcript with Gemini:', error);
    const err = error as { message?: string };
    return {
      success: false,
      error: err.message || 'Failed to analyze transcript',
    };
  }
}
