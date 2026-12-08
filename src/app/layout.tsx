import type { Metadata } from "next";
import "./globals.css";

const SITE_URL = "https://blindchat-beryl.vercel.app";
const SITE_TITLE = "BlindChat — Free Anonymous Random Chat & Private Rooms";
const SITE_DESCRIPTION =
  "Talk to strangers online anonymously with zero sign-up. Match by interests, create unlimited private chat rooms, and share text, photos, and videos safely on BlindChat.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  keywords: [
    "anonymous chat",
    "talk to strangers",
    "random chat online",
    "omegle alternative",
    "private chat room",
    "free text chat",
    "blindchat",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    siteName: "BlindChat",
    type: "website",
  },
  robots: {
    index: true,
    follow: true,
  },
  verification: {
    google: "GV_SDk_EOJciXeUactzR7O-XNROi_YAEIZT-M5HMFMo",
  },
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
        <script
          data-cfasync="false"
          src="https://bicea.org/14/2272674b97fbb360948d4e49d7e59536"
          async
        ></script>
      </body>
    </html>
  );
}
