import { NextRequest, NextResponse } from 'next/server';
import { getVideoInfo, getGeminiOCR, extractVideoId } from '@/lib/youtube-service';
import { extractLocations } from '@/lib/gemini-text-service';
import { geocodeLocations } from '@/lib/google-maps-service';
import { Location } from '@/lib/types';

function isTravelVideo(title: string, description: string): boolean {
  const travelKeywords = [
    'travel', 'trip', 'visit', 'tour', 'guide', 'explore', 'adventure', 'journey', 'vacation', 'holiday',
    'food', 'restaurant', 'cafe', 'eat', 'dining', 'cuisine', 'foodie', 'street food', 'best places to eat',
    'city', 'country', 'destination', 'place', 'where to', 'things to do', 'what to do',
    'hours in', 'days in', 'week in', 'layover',
    'attraction', 'sight', 'landmark', 'museum', 'temple', 'beach', 'mountain', 'hotel', 'stay',
    'vlog', 'visited', 'recommend', 'hidden gem', 'must visit', 'bucket list'
  ];

  const combined = `${title} ${description}`.toLowerCase();
  return travelKeywords.some(keyword => combined.includes(keyword.toLowerCase()));
}

function countSpecificLocations(locations: Location[]): number {
  if (locations.length === 0) return 0;

  const specificCategories = ['food', 'restaurant', 'cafe', 'attraction', 'hotel', 'shopping', 'viewpoint'];
  let specificCount = 0;

  for (const loc of locations) {
    const category = (loc.category || '').toLowerCase();
    if (specificCategories.some(cat => category.includes(cat))) {
      specificCount++;
    } else if (!/(city|district|area|neighborhood|region|town|province)/i.test(loc.name)) {
      specificCount++;
    }
  }

  return specificCount;
}

export async function POST(request: NextRequest) {
  try {
    const { youtubeUrl } = await request.json();

    if (!youtubeUrl) {
      return NextResponse.json({ success: false, error: 'YouTube URL is required' }, { status: 400 });
    }

    const videoId = extractVideoId(youtubeUrl);
    if (!videoId) {
      return NextResponse.json({ success: false, error: 'Invalid YouTube URL' }, { status: 400 });
    }

    let allLocations: Location[] = [];
    let videoTitle = 'Unknown Video';
    let primaryLocation: string | undefined;

    // TIER 1: Get video description (FREE, instant)
    console.log('TIER 1: Fetching video description...');
    const descriptionResult = await getVideoInfo(youtubeUrl);

    if (descriptionResult.success && descriptionResult.transcript) {
      videoTitle = descriptionResult.videoTitle || videoTitle;

      // Check video duration
      if (descriptionResult.durationMinutes && descriptionResult.durationMinutes > 120) {
        return NextResponse.json({
          success: false,
          error: `Video is too long (${descriptionResult.durationMinutes} minutes). Please use videos under 2 hours.`
        }, { status: 400 });
      }

      // Check if video is travel-related
      if (!isTravelVideo(videoTitle, descriptionResult.transcript)) {
        return NextResponse.json({
          success: false,
          error: 'This video does not appear to be travel-related. Please use travel, food, or location recommendation videos.'
        }, { status: 400 });
      }

      // Analyze description with Claude
      const descAnalysis = await extractLocations(descriptionResult.transcript, videoTitle);
      if (descAnalysis.success && descAnalysis.locations) {
        allLocations = [...descAnalysis.locations];
        primaryLocation = descAnalysis.primaryLocation;
        console.log(`Found ${allLocations.length} locations from description`);
      }
    }

    // Check if we need TIER 2
    const specificLocationsFromTier1 = countSpecificLocations(allLocations);
    console.log(`Tier 1 found ${specificLocationsFromTier1} specific location(s), ${allLocations.length} total`);

    // TIER 2: Gemini OCR if needed - run if we have few specific locations OR few total locations
    const needsTier2 = specificLocationsFromTier1 < 5 || allLocations.length < 8;
    if (needsTier2) {
      console.log('TIER 2: Running Gemini OCR...');
      const ocrResult = await getGeminiOCR(youtubeUrl);

      if (ocrResult.success && ocrResult.transcript) {
        const ocrAnalysis = await extractLocations(ocrResult.transcript, videoTitle);
        if (ocrAnalysis.success && ocrAnalysis.locations) {
          const newLocations = ocrAnalysis.locations.filter(
            (loc) => !allLocations.some((existing) => existing.name === loc.name)
          );
          allLocations = [...allLocations, ...newLocations];
          if (!primaryLocation && ocrAnalysis.primaryLocation) {
            primaryLocation = ocrAnalysis.primaryLocation;
          }
          console.log(`Found ${newLocations.length} additional locations from OCR`);
        }
      }
    }

    if (allLocations.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'No places found in this video. Try a different travel video.'
      }, { status: 404 });
    }

    console.log(`Total locations found: ${allLocations.length}`);

    // STEP 3: Geocode locations
    console.log('Geocoding locations...');
    const geocodedLocations = await geocodeLocations(allLocations, primaryLocation);

    // Debug info
    const debugInfo = {
      tier1LocationCount: specificLocationsFromTier1,
      tier2Used: needsTier2,
      totalLocations: geocodedLocations.length,
      descriptionLength: descriptionResult.transcript?.length || 0,
    };
    console.log('Processing complete:', debugInfo);

    return NextResponse.json({
      success: true,
      locations: geocodedLocations,
      videoTitle,
      youtubeUrl,
      primaryLocation,
      debug: debugInfo,
    });
  } catch (error: unknown) {
    console.error('Processing error:', error);
    const err = error as { message?: string };
    return NextResponse.json({
      success: false,
      error: err.message || 'An error occurred while processing the video'
    }, { status: 500 });
  }
}
