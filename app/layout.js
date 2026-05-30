import { Manrope, Oxanium } from "next/font/google";
import "./globals.css";

const fontBody = Manrope({
  variable: "--font-body",
  subsets: ["latin"],
});

const fontDisplay = Oxanium({
  variable: "--font-display",
  subsets: ["latin"],
});

export const metadata = {
  title: "GameTrailer AI",
  description: "Create a game trailer and landing page in 5 minutes",
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${fontBody.variable} ${fontDisplay.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
