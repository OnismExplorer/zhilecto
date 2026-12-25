/** 拍照录题, shared by the page and the server. */
export const SCAN_LIMITS = { images: 6, imageBytes: 4 * 1024 * 1024, side: 2000 } as const;
/** Take down the questions as printed, or make questions from notes. */
export const SCAN_MODES = ["copy", "make"] as const;
export type ScanMode = (typeof SCAN_MODES)[number];
