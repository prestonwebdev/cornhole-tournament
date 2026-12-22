import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ClerkProvider } from "@clerk/nextjs";
import { clerkAppearance, clerkLocalization } from "@/lib/clerk-config";
import { MotionProvider } from "@/components/animations/motion-provider";

const inter = Inter({ subsets: ["latin"] });

// Dark-only app: one theme color matching the page background. viewport-fit
// lets content reach the screen edges; shells pad with env(safe-area-inset-*).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#1a1a1a",
  colorScheme: "dark",
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://copperbend-cornhole.vercel.app"),
  title: "Cornhole Tournament",
  description: "Sign up and compete in our cornhole tournament",
  openGraph: {
    title: "Copperbend Cornhole Tournament",
    description: "Sign up and compete in our cornhole tournament",
    images: [
      {
        url: "/link-preview.png",
        width: 1200,
        height: 630,
        alt: "Copperbend Cornhole Tournament",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Copperbend Cornhole Tournament",
    description: "Sign up and compete in our cornhole tournament",
    images: ["/link-preview.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <ClerkProvider
          signInUrl="/login"
          signUpUrl="/login"
          appearance={clerkAppearance}
          localization={clerkLocalization}
        >
          <MotionProvider>
            <main className="min-h-dvh bg-[#1a1a1a]">
              {children}
            </main>
          </MotionProvider>
          <Toaster />
        </ClerkProvider>
      </body>
    </html>
  );
}
