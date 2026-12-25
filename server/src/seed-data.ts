import type { Item } from "@gearshelf/shared";

/** Invented catalog and demo accounts. Nothing here refers to a real business or person. */
export const DEMO_PASSWORD = "gearshelf-demo-2026";

export const DEMO_USERS = [
  { email: "clerk@gearshelf.test", role: "clerk" },
  { email: "renter@gearshelf.test", role: "renter" },
  { email: "second.renter@gearshelf.test", role: "renter" },
] as const;

const item = (
  id: number,
  name: string,
  category: string,
  dailyPriceCents: number,
  depositCents: number,
  description: string,
): Item => ({ id, name, category, dailyPriceCents, depositCents, description });

export const CATALOG: readonly Item[] = [
  item(1, "Mirrorless camera", "Photo & video", 4500, 40000, "Full-frame body with 4K video and two batteries."),
  item(2, "Fast prime lens", "Photo & video", 1800, 15000, "50mm f/1.4 for portraits and low light."),
  item(3, "Camera drone", "Photo & video", 6000, 60000, "Folding 4K drone with three batteries."),
  item(4, "Wireless lavalier mic kit", "Audio & light", 2000, 12000, "Two clip-on transmitters and one receiver."),
  item(5, "LED light panel kit", "Audio & light", 2200, 14000, "Two dimmable panels with stands."),
  item(6, "Video tripod", "Photo & video", 900, 6000, "Fluid head, extends to 170 cm."),
  item(7, "Portable projector", "Events", 2500, 20000, "1080p projector with HDMI and built-in speaker."),
  item(8, "Portable PA speaker", "Events", 2400, 18000, "Battery PA with Bluetooth and a wired microphone."),
  item(9, "Cordless hammer drill", "Tools", 1200, 8000, "18V drill with bit set and spare battery."),
  item(10, "Orbital sander", "Tools", 800, 5000, "Random orbital sander with dust bag."),
  item(11, "Pressure washer", "Tools", 2000, 12000, "Electric washer with patio attachment."),
  item(12, "Four-person tent", "Outdoor", 1500, 9000, "Waterproof dome tent, pitches in ten minutes."),
];
