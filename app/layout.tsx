import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "@/styles/globals.css";
import { Analytics } from "@vercel/analytics/next";
import { Footer } from "@/components";

export const metadata: Metadata = {
  title: "¿Cuánto Te Debo?",
  description: "Dividí los gastos del grupo y mirá quién le paga a quién",
  authors: [
    {
      name: "Sebastian Alfieri",
      url: "https://www.linkedin.com/in/sebastianalfieri/",
    },
  ],
  // Los íconos y la imagen para compartir salen de app/ (favicon.ico, icon.png, apple-icon.png, opengraph-image.png).
  // Sin metadataBase: en Vercel, Next.js arma las URLs absolutas con el dominio de producción del proyecto.
  openGraph: {
    type: "website",
    locale: "es_AR",
    siteName: "¿Cuánto Te Debo?",
    title: "¿Cuánto Te Debo?",
    description: "Dividí los gastos del grupo y mirá quién le paga a quién",
  },
  twitter: {
    card: "summary_large_image",
  },
  // openGraph: {
  //   type: "website",
  //   url: "https://subelealamexcla.byspotify.com",
  //   images: [
  //     {
  //       url: "share/Share-600x600.png",
  //       width: 600,
  //       height: 600,
  //       alt: "The Corner logo",
  //     },
  //     {
  //       url: "/share/Share-1024x512.png",
  //       width: 1024,
  //       height: 512,
  //       alt: "The Corner logo",
  //     },
  //     {
  //       url: "share/Share-1080x1080.png",
  //       width: 1080,
  //       height: 1080,
  //       alt: "The Corner logo",
  //     },
  //     {
  //       url: "/share/Share-1080x1920.png",
  //       width: 1080,
  //       height: 1920,
  //       alt: "The Corner logo",
  //     },
  //   ],
  // },
};

export const viewport: Viewport = {
  themeColor: "#1d4fd6",
};

// Manrope guardada en el proyecto (variable, 200–800, solo latin): el build no depende de Google Fonts,
// que en Vercel a veces no responde y rompía el deploy.
const manrope = localFont({
  src: "./fonts/manrope-latin.woff2",
  weight: "200 800",
  variable: "--font-sans",
  display: "swap",
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className={manrope.variable}>
        {children} <Analytics />
        <Footer />
      </body>
    </html>
  );
}
