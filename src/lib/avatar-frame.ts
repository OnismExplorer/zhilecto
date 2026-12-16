/** The ring an avatar frame (bought with points) draws around the avatar: box shadows, no layout. */
export function avatarFrameShadow(frame: string | undefined | null) {
  if (frame === "sun") return "0 0 0 2px var(--surface), 0 0 0 3.5px var(--sun), 0 0 14px -2px var(--sun)";
  if (frame === "pine") return "0 0 0 2px var(--surface), 0 0 0 3.5px var(--pine), 0 0 0 5px color-mix(in oklab, var(--jade) 45%, transparent)";
  return undefined;
}
