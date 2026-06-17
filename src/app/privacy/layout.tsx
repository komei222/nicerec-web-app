import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy - NiceRec",
  description: "NiceRec privacy policy. Learn how we handle your data when using our YouTube travel location extraction service.",
  alternates: {
    canonical: "https://nicerec.app/privacy",
  },
};

export default function PrivacyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
