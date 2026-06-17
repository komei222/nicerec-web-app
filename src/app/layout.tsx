import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Providers } from "@/components/providers";
import Script from "next/script";
import "./globals.css";

const GA_MEASUREMENT_ID = "G-JGQTQQZ93Y";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NiceRec - Extract Travel Locations from YouTube Videos",
  description: "Turn YouTube travel videos into trip planning lists. Paste a travel vlog URL and instantly get all recommended restaurants, attractions, hotels, and places to visit with Google Maps links.",
  keywords: [
    "nicerec",
    "nice rec",
    "youtube to travel",
    "youtube travel locations",
    "extract locations from youtube",
    "travel video to list",
    "youtube travel recommendations",
    "travel vlog locations",
    "youtube trip planner",
    "travel guide extractor",
    "youtube to google maps",
    "travel video analyzer",
    "japan travel youtube",
    "tokyo travel guide",
    "travel itinerary from youtube"
  ],
  authors: [{ name: "NiceRec" }],
  creator: "NiceRec",
  publisher: "NiceRec",
  applicationName: "NiceRec",
  metadataBase: new URL("https://nicerec.app"),
  alternates: {
    canonical: "https://nicerec.app",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  manifest: "/site.webmanifest",
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://nicerec.app",
    siteName: "NiceRec",
    title: "NiceRec - Extract Travel Locations from YouTube Videos",
    description: "Turn YouTube travel videos into trip planning lists. Get all recommended places with Google Maps links instantly.",
    images: [
      {
        url: "/android-chrome-512x512.png",
        width: 512,
        height: 512,
        alt: "NiceRec - Smiling Map Pin Logo",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "NiceRec - YouTube to Travel Locations",
    description: "Turn travel vlogs into trip planning lists with Google Maps links",
    images: ["/android-chrome-512x512.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: "bXXDnOzkiPdZHomzqXKxIUvEEqKGSI9Wran_z7LZ5qE",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        {/* Structured Data for SEO */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "WebApplication",
              "name": "NiceRec",
              "alternateName": ["Nice Rec", "NiceRec App"],
              "description": "Extract travel locations from YouTube videos. Turn travel vlogs into trip planning lists with Google Maps links.",
              "url": "https://nicerec.app",
              "applicationCategory": "TravelApplication",
              "operatingSystem": "Web",
              "offers": {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "USD"
              },
              "featureList": [
                "Extract locations from YouTube travel videos",
                "Google Maps integration",
                "Export to CSV",
                "Save travel lists"
              ]
            })
          }}
        />
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            var _adminEmails = ['komeiw222@gmail.com'];
            var _storedEmail = '';
            try { _storedEmail = localStorage.getItem('nicerec-admin-email') || ''; } catch(e) {}
            var _isAdmin = _adminEmails.indexOf(_storedEmail) !== -1;
            if (!_isAdmin) {
              gtag('config', '${GA_MEASUREMENT_ID}', {
                page_title: document.title,
                page_location: window.location.href,
              });
            }
          `}
        </Script>
        {/* Microsoft Clarity - Session Recording & Heatmaps */}
        <Script id="microsoft-clarity" strategy="afterInteractive">
          {`
            (function(c,l,a,r,i,t,y){
              c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
              t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
              y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
            })(window, document, "clarity", "script", "vcbpjns4jq");
          `}
        </Script>
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
