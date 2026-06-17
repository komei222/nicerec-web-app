import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign In to NiceRec - YouTube Travel Location Extractor",
  description: "Sign in or create a NiceRec account to save your travel lists and extract locations from YouTube travel videos.",
  alternates: {
    canonical: "https://nicerec.app/login",
  },
};

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
