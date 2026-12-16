import { clsx } from "clsx";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

/**
 * Safe Markdown rendering. Raw HTML is never rendered (react-markdown ignores it without
 * rehype-raw), the output is sanitized, links are limited to http(s)/mailto and images to https
 * or the account's own attachments.
 */
const ATTACHMENT_SRC = /^\/api\/attachments\/[0-9a-f-]{36}(\?bank=[\w-]{16,64})?$/;

export function safeUrl(url: string, key: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith("#")) return trimmed;
  // The account's own uploaded images (served only to the owner or bank viewers).
  if (ATTACHMENT_SRC.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (key === "src") return u.protocol === "https:" ? trimmed : "";
    return ["http:", "https:", "mailto:"].includes(u.protocol) ? trimmed : "";
  } catch {
    return "";
  }
}

export function slugify(text: string): string {
  return (
    "h-" +
    text
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
  );
}

function textOf(children: unknown): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(textOf).join("");
  if (children && typeof children === "object" && "props" in children) {
    return textOf((children as { props: { children?: unknown } }).props.children);
  }
  return "";
}

const components: Components = {
  a: ({ href, children, node: _node, ...rest }) => {
    const external = !!href && /^https?:/i.test(href);
    return (
      <a href={href} {...rest} {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}>
        {children}
      </a>
    );
  },
  h2: ({ children, node: _node, ...rest }) => (
    <h2 id={slugify(textOf(children))} {...rest}>
      {children}
    </h2>
  ),
  h3: ({ children, node: _node, ...rest }) => (
    <h3 id={slugify(textOf(children))} {...rest}>
      {children}
    </h3>
  ),
  img: ({ src, alt, node: _node, ...rest }) =>
    // eslint-disable-next-line @next/next/no-img-element
    src ? <img src={String(src)} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" {...rest} /> : null,
};

/** Images of a shared bank are fetched through the bank (`?bank=` id or share token). */
function bankComponents(bankRef: string): Components {
  return {
    ...components,
    img: ({ src, alt, node: _node, ...rest }) => {
      if (!src) return null;
      const url = String(src);
      const resolved = url.startsWith("/api/attachments/") && !url.includes("?") ? `${url}?bank=${encodeURIComponent(bankRef)}` : url;
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={resolved} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" {...rest} />;
    },
  };
}

export function Markdown({ children, className, bankRef }: { children: string; className?: string; bankRef?: string }) {
  if (!children.trim()) return null;
  return (
    <div className={clsx("prose-zl", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize, [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        urlTransform={safeUrl}
        components={bankRef ? bankComponents(bankRef) : components}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** Extracts level-2/3 headings for a table of contents. */
export function extractHeadings(markdown: string): { level: 2 | 3; text: string; id: string }[] {
  const out: { level: 2 | 3; text: string; id: string }[] = [];
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const m = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      const text = m[2].replace(/[*_`~]/g, "");
      out.push({ level: m[1].length as 2 | 3, text, id: slugify(text) });
    }
  }
  return out;
}
