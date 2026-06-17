import Anthropic from '@anthropic-ai/sdk';
import { AnalysisResult, Location } from './types';

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    const apiKey = process.env.CLAUDE_API_KEY;

    if (!apiKey) {
      throw new Error('Claude API key not configured. Please set CLAUDE_API_KEY in your environment variables');
    }

    client = new Anthropic({ apiKey });
  }

  return client;
}

export async function extractLocations(
  transcript: string,
  videoTitle: string
): Promise<AnalysisResult> {
  try {
    console.log('Calling Claude API to extract locations...');
    const anthropic = getClient();

    const prompt = `You are analyzing a YouTube travel video to extract all mentioned locations with specific names and group related recommendations.

Video Title: ${videoTitle}

Content:
${transcript}

FIRST, identify the PRIMARY LOCATION (city and country) from the video title. For example:
- "24 hours in Manila" -> "Manila, Philippines"
- "Tokyo food guide" -> "Tokyo, Japan"
- "Things to do in Paris" -> "Paris, France"

Then, extract ALL locations that have SPECIFIC NAMES mentioned. Include:
- Restaurants, cafes, food stalls (extract ALL named food places - this is critical!)
- Tourist attractions and landmarks
- Hotels and accommodations
- Viewpoints and scenic spots
- Shopping areas, markets, and streets
- Neighborhoods and districts

For each location, provide:
1. The CORRECT name - YouTube auto-captions often have pronunciation errors. Use your knowledge to correct them:
   - "Shaalan" or "Shalan" in Paris → likely "Chez Alain" (French restaurant naming)
   - "Shushu" in Paris → likely "Chouchou" (French word)
   - "Coy" for a Japanese restaurant → likely "Koi"
   - Always prefer the standard spelling used by the actual establishment
2. A category (Food, Attraction, Hotel, Shopping, Viewpoint, Neighborhood, etc.)
3. Concise notes (one sentence) - describe what the place IS, using your own knowledge:
   - GOOD: "Historic French bakery famous for croissants and pain au chocolat"
   - GOOD: "Autonomous community on Spain's eastern coast known for paella and beaches"
   - BAD: "Place where they tried amazing pastries" (describes video, not place)
   - BAD: "Main city where they explored tourist spots" (describes video, not place)
4. "area" field - ALWAYS try to determine the neighborhood/district. Use your knowledge of the city:
   - In Paris: Opéra, Marais, Montmartre, Saint-Germain, etc.
   - In Tokyo: Shibuya, Shinjuku, Ginza, Asakusa, etc.
   - Only set to null if you truly cannot determine the area
5. "timestamp" - extract from the [MM:SS] prefix where this SPECIFIC place is mentioned

CRITICAL: DEDUPLICATION
- Watch for phonetic duplicates! If the same place appears with different spellings (e.g., "Chez Alain Miam Miam" and "Shaalan Miam Miam"), keep ONLY the correct spelling
- If you're unsure which spelling is correct, use the one that matches the local language (French names in France, Japanese in Japan, etc.)

CRITICAL: AREA ASSIGNMENT
- ALWAYS assign an area when possible - use your knowledge of the city's neighborhoods
- Research the location mentally: "Bachir ice cream in Paris" → it's near Marais, so area = "Marais"
- Only use null for area if you genuinely cannot determine the neighborhood
- This helps users navigate by district

CRITICAL GROUPING RULES:
- **If the video focuses on a specific neighborhood** (e.g., "24 hours in BGC", "BGC food guide"):
  -> Set area to that neighborhood name for ALL locations
  -> Everything in a neighborhood-focused video should be grouped under that one neighborhood

- **City-wide videos** (covering multiple neighborhoods): Set area to each location's specific neighborhood

Return the results as a JSON object in this exact format:
{
  "primaryLocation": "City, Country",
  "locations": [
    {
      "name": "Correct Location Name (fix pronunciation errors)",
      "category": "Category",
      "notes": "Brief description of what this place is",
      "area": "Neighborhood/District Name (try to always provide this)",
      "timestamp": "MM:SS or null"
    }
  ]
}

RULES FOR WHAT TO INCLUDE:
- Include: Named restaurants, even if name is in another language
- Include: Street names, temple names, attraction names
- Include: Any place with a proper name, even if partial
- Skip: Pure generic descriptions WITHOUT any name
- Skip: Pronouns only (e.g., "this place", "here", "there")
- Skip: Duplicates (same place with different phonetic spellings)

IMPORTANT:
- CORRECT pronunciation errors in names - don't just transcribe what you hear
- ALWAYS try to assign an area/neighborhood
- Food locations are the most important
- Notes MUST describe the PLACE using your knowledge (what it is, what it's known for) - NEVER describe what happened in the video or what the creator did there
- Keep notes concise (one sentence max) but helpful for trip planning

Return ONLY the JSON object with primaryLocation and locations array, no additional text`;

    console.log(`Sending ${transcript.length} characters to Claude...`);

    const message = await anthropic.messages.create({
      model: 'claude-sonnet-4-5-20250929',
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
    });

    console.log('Received response from Claude');

    const responseText = message.content[0].type === 'text' ? message.content[0].text : '';

    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Failed to parse locations from Claude response');
    }

    const result = JSON.parse(jsonMatch[0]);
    const rawLocations = result.locations || [];
    const primaryLocation: string = result.primaryLocation || '';

    // Process locations and convert timestamps to seconds
    const locations: Location[] = rawLocations.map((loc: Location & { timestamp?: string }) => {
      const location: Location = {
        name: loc.name,
        category: loc.category,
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
    });

    console.log(`Extracted ${locations.length} locations from Claude response`);
    if (primaryLocation) {
      console.log(`Primary location identified: ${primaryLocation}`);
    }

    return {
      success: true,
      locations,
      primaryLocation,
    };
  } catch (error: unknown) {
    console.error('Error analyzing transcript with Claude:', error);
    const err = error as { message?: string };
    return {
      success: false,
      error: err.message || 'Failed to analyze transcript',
    };
  }
}
