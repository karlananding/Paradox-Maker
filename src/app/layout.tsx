import type { Metadata } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  weight: "400",
  subsets: ["latin"],
});

const TITLE = "Paradox Maker — AI Cross-Domain Innovation Engine by Gunu Kim";
const DESCRIPTION =
  "Enter any technology, theory, or industry. Paradox Maker skips the obvious neighbors with vector embeddings and collides your idea with distant domains into 3 original paradoxes.";

export const metadata: Metadata = {
  metadataBase: new URL("https://paradoxmaker.gunukim.com"),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "Paradox Maker",
  authors: [{ name: "Gunu Kim", url: "https://gunukim.com" }],
  creator: "Gunu Kim",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Paradox Maker",
    title: TITLE,
    description: DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${instrumentSerif.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
