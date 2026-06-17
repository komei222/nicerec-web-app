import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service - NiceRec",
  description: "NiceRec terms of service for the YouTube travel location extraction tool.",
  alternates: {
    canonical: "https://nicerec.app/terms",
  },
};

export default function TermsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
