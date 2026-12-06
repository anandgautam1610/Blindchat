import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  title: "BlindChat — Anonymous Random Text Chat",
  description:
    "BlindChat: Anonymous random chat • No video. Instant 1-on-1 text conversations with interest matching, ephemeral media sharing, and zero-trace guest privacy.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0B0F19] text-slate-100 antialiased selection:bg-indigo-500/30 selection:text-indigo-200">
        {children}
        <Script
          id="adsterra-social-bar"
          data-cfasync="false"
          src="https://bicea.org/14/2272674b97fbb360948d4e49d7e59536"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
