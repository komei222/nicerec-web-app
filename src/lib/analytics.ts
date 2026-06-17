// Google Analytics event tracking

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

// Admin emails excluded from analytics tracking
const ADMIN_EMAILS = ['komeiw222@gmail.com'];

function isAdmin(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const stored = localStorage.getItem('nicerec-admin-email');
    return stored ? ADMIN_EMAILS.includes(stored) : false;
  } catch {
    return false;
  }
}

function shouldTrack(): boolean {
  return typeof window !== 'undefined' && !!window.gtag && !isAdmin();
}

// Track when a video is processed
export function trackVideoProcessed(params: {
  videoTitle: string;
  destination?: string;
  locationCount: number;
  processingTime?: number;
}) {
  if (shouldTrack()) {
    window.gtag!('event', 'video_processed', {
      video_title: params.videoTitle,
      destination: params.destination || 'unknown',
      location_count: params.locationCount,
      processing_time: params.processingTime,
    });
  }
}

// Track sign ups
export function trackSignUp(method: 'email' | 'google' | 'phone') {
  if (shouldTrack()) {
    window.gtag!('event', 'sign_up', {
      method: method,
    });
  }
}

// Track purchases
export function trackPurchase(params: {
  type: 'credits' | 'subscription';
  value: number;
  currency?: string;
}) {
  if (shouldTrack()) {
    window.gtag!('event', 'purchase', {
      transaction_id: `${Date.now()}`,
      value: params.value,
      currency: params.currency || 'USD',
      items: [{
        item_name: params.type === 'credits' ? '5 Credits' : 'Unlimited Monthly',
        price: params.value,
      }],
    });
  }
}

// Track when user clicks extract button
export function trackExtractClick(hasCredits: boolean, isLoggedIn: boolean) {
  if (shouldTrack()) {
    window.gtag!('event', 'extract_click', {
      has_credits: hasCredits,
      is_logged_in: isLoggedIn,
    });
  }
}

// Track saved list actions
export function trackListSaved(locationCount: number, destination?: string) {
  if (shouldTrack()) {
    window.gtag!('event', 'list_saved', {
      location_count: locationCount,
      destination: destination || 'unknown',
    });
  }
}

// Track export actions
export function trackExport(type: 'clipboard' | 'csv') {
  if (shouldTrack()) {
    window.gtag!('event', 'export', {
      export_type: type,
    });
  }
}
