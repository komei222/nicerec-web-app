import type { Metadata } from "next";
import Link from "next/link";
import Script from "next/script";

export const metadata: Metadata = {
  title: "About NiceRec - Turn YouTube Travel Videos into Trip Plans",
  description:
    "NiceRec extracts travel locations from YouTube videos and creates trip planning lists with Google Maps links. Learn how NiceRec works and frequently asked questions.",
  alternates: {
    canonical: "https://nicerec.app/about",
  },
  openGraph: {
    title: "About NiceRec - YouTube Travel Video Location Extractor",
    description:
      "Turn any YouTube travel vlog into a curated list of restaurants, attractions, hotels, and places to visit with Google Maps links.",
    url: "https://nicerec.app/about",
  },
};

const faqs = [
  {
    question: "What is NiceRec?",
    answer:
      "NiceRec is a web tool that extracts travel locations from YouTube videos. Paste any travel vlog URL and NiceRec will analyze the video to identify restaurants, attractions, hotels, viewpoints, and shopping spots the creator visited. Each location comes with Google Maps links so you can plan your trip instantly.",
  },
  {
    question: "How does NiceRec work?",
    answer:
      "NiceRec uses AI to analyze YouTube travel videos in three tiers: first it reads the video description, then performs optical character recognition (OCR) on video frames to read signs and text, and finally analyzes video captions. All extracted locations are verified against Google Places to ensure accuracy and provide correct addresses and map links.",
  },
  {
    question: "Is NiceRec free to use?",
    answer:
      "Yes! NiceRec offers a free trial so you can try it out. After your free extraction, you can purchase additional credits to extract more videos. Each credit lets you extract all locations from one YouTube video.",
  },
  {
    question: "What types of YouTube videos work with NiceRec?",
    answer:
      "NiceRec works best with travel vlogs, food tours, city guides, and destination videos. Any YouTube video where the creator visits and shows specific places — restaurants, cafes, attractions, hotels, markets, temples, shops — will work well. The tool is optimized for travel content from any country or city.",
  },
  {
    question: "Can I save and export my extracted locations?",
    answer:
      "Yes! After NiceRec extracts locations from a video, you can save the list to your account and access it anytime. You can also export the locations as a CSV file for use in Google Sheets, trip planning apps, or other tools.",
  },
  {
    question: "How accurate are the extracted locations?",
    answer:
      "NiceRec verifies every extracted location against Google Places API to ensure accuracy. The tool corrects common spelling mistakes from auto-captions and OCR, and provides the official establishment name, address, and category. Multiple processing passes are used to maximize coverage.",
  },
  {
    question: "Does NiceRec work for videos in any language?",
    answer:
      "NiceRec works best with English-language videos but can extract locations from videos in many languages, especially when location names appear as on-screen text or in the video description. The Google Places verification step helps match locations regardless of language.",
  },
  {
    question: "What information does NiceRec provide for each location?",
    answer:
      "For each location, NiceRec provides: the establishment name, category (Food, Attraction, Shopping, Hotel, etc.), a brief description, the neighborhood/area, a timestamp linking to when the location appears in the video, and a Google Maps link for directions.",
  },
];

export default function AboutPage() {
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  };

  return (
    <>
      <Script
        id="faq-schema"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-white">
        <div className="max-w-3xl mx-auto px-4 py-16">
          <Link
            href="/"
            className="text-blue-400 hover:text-blue-300 mb-8 inline-block"
          >
            &larr; Back to NiceRec
          </Link>

          <h1 className="text-4xl font-bold mb-4">About NiceRec</h1>

          <section className="mb-12">
            <p className="text-lg text-gray-300 mb-4">
              NiceRec turns YouTube travel videos into actionable trip planning
              lists. Instead of pausing and rewinding videos to catch restaurant
              names or attraction details, paste a URL and let NiceRec do the
              work.
            </p>
            <p className="text-lg text-gray-300 mb-4">
              Every extracted location includes a Google Maps link, making it
              easy to save places, plan routes, and build your itinerary from
              your favorite travel creators&apos; recommendations.
            </p>
          </section>

          <section className="mb-12">
            <h2 className="text-2xl font-semibold mb-6">How NiceRec Works</h2>
            <div className="space-y-4">
              <div className="bg-slate-800/50 rounded-lg p-4">
                <h3 className="font-semibold text-blue-400 mb-1">
                  1. Paste a YouTube URL
                </h3>
                <p className="text-gray-400">
                  Copy the URL of any travel vlog, food tour, or city guide
                  video from YouTube.
                </p>
              </div>
              <div className="bg-slate-800/50 rounded-lg p-4">
                <h3 className="font-semibold text-blue-400 mb-1">
                  2. AI Analysis
                </h3>
                <p className="text-gray-400">
                  NiceRec analyzes the video description, on-screen text (OCR),
                  and captions to extract every named location the creator
                  visited.
                </p>
              </div>
              <div className="bg-slate-800/50 rounded-lg p-4">
                <h3 className="font-semibold text-blue-400 mb-1">
                  3. Get Your List
                </h3>
                <p className="text-gray-400">
                  Receive a curated list of restaurants, attractions, hotels, and
                  more — each with a category, description, video timestamp, and
                  Google Maps link.
                </p>
              </div>
            </div>
          </section>

          <section className="mb-12">
            <h2 className="text-2xl font-semibold mb-6">
              Frequently Asked Questions
            </h2>
            <div className="space-y-4">
              {faqs.map((faq, index) => (
                <div key={index} className="bg-slate-800/50 rounded-lg p-5">
                  <h3 className="font-semibold text-white mb-2">
                    {faq.question}
                  </h3>
                  <p className="text-gray-400 text-sm leading-relaxed">
                    {faq.answer}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="text-center mt-16">
            <h2 className="text-2xl font-semibold mb-4">Ready to Try?</h2>
            <p className="text-gray-400 mb-6">
              Extract locations from your first YouTube travel video for free.
            </p>
            <Link
              href="/"
              className="inline-block bg-blue-600 hover:bg-blue-700 text-white font-semibold px-8 py-3 rounded-lg transition-colors"
            >
              Try NiceRec Free
            </Link>
          </section>

          <footer className="mt-16 pt-8 border-t border-slate-800 text-center text-sm text-gray-500">
            <p>
              &copy; {new Date().getFullYear()} NiceRec. All rights reserved.
            </p>
            <div className="mt-2 space-x-4">
              <Link href="/terms" className="hover:text-gray-400">
                Terms
              </Link>
              <Link href="/privacy" className="hover:text-gray-400">
                Privacy
              </Link>
              <Link href="/pricing" className="hover:text-gray-400">
                Pricing
              </Link>
            </div>
          </footer>
        </div>
      </div>
    </>
  );
}
