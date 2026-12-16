import { clsx } from "clsx";
import { avatarFrameShadow } from "@/lib/avatar-frame";

/**
 * A person's picture, or the first character of their name on the app's pine gradient. Works in
 * server and client components; `frame` is the avatar frame bought with points.
 */
export function UserAvatar({
  name,
  email,
  url,
  frame,
  className = "size-9 text-body",
}: {
  name: string | null | undefined;
  email?: string | null;
  url?: string | null;
  frame?: string | null;
  className?: string;
}) {
  const initial = (name || email || "知").trim().charAt(0).toUpperCase();
  const ring = avatarFrameShadow(frame);
  return (
    <span
      className={clsx(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[color-mix(in_oklab,var(--pine)_55%,var(--jade))] to-pine font-medium text-on-pine",
        !ring && "shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_0_0_2px_var(--surface),0_0_0_2.5px_var(--line)]",
        className,
      )}
      style={ring ? { boxShadow: ring } : undefined}
      aria-hidden="true"
    >
      {initial}
      {url && (
        // Small, already square pictures (uploaded ones are versioned; GitHub's come from its CDN).
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 size-full rounded-full object-cover" />
      )}
    </span>
  );
}
