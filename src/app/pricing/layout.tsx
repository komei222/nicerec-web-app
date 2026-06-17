import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "NiceRec Pricing - Credits for YouTube Travel Video Extraction",
  description: "Get credits to extract travel locations from YouTube videos. Free trial included. Affordable plans for travelers and content creators.",
  alternates: {
    canonical: "https://nicerec.app/pricing",
  },
};

export default function PricingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
