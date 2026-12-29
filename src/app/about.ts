import type { Metadata } from "next";

const title = "Maaya: the gym buddy who notices";
const description = "Maaya is a gym buddy for people who are just getting started.";
const images = [{ url: "/opengraph-image.jpg", width: 1200, height: 630, alt: "A striped figure running in front of the word MAAYA, with the line: Showing up is easier when someone notices." }];

/** What search and a link to this site show. */
export const ABOUT = {
  title,
  description,
  openGraph: { title, description, siteName: "Maaya", type: "website", url: "/", images },
  twitter: { card: "summary_large_image", title, description, images },
} satisfies Metadata;
