import { clsx } from "clsx";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { MermaidDiagram } from "@/components/content/mermaid-diagram";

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

type PluggableList = NonNullable<Options["rehypePlugins"]>;
type HastNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HastNode[] };

const textOf = (node: HastNode): string => (node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join(""));

/** Formulas pass the sanitizer as `<code class="language-math math-inline">` and are drawn after it. */
const SCHEMA = {
  ...defaultSchema,
  attributes: { ...defaultSchema.attributes, code: [["className", /^language-./, "math-inline", "math-display"] as [string, ...(string | RegExp)[]]] },
};

/** Anchors of the table of contents, from the heading as written (a drawn formula repeats itself in its markup). */
const headingIds = () => (tree: HastNode) => {
  const visit = (node: HastNode) => {
    if (node.tagName === "h2" || node.tagName === "h3") node.properties = { ...node.properties, id: slugify(textOf(node)) };
    else node.children?.forEach(visit);
  };
  visit(tree);
};

const components: Components = {
  a: ({ href, children, node: _node, ...rest }) => {
    const external = !!href && /^https?:/i.test(href);
    return (
      <a href={href} {...rest} {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}>
        {children}
      </a>
    );
  },
  pre: ({ children, node, ...rest }) => {
    const code = node?.children[0] as HastNode | undefined;
    const kind = code?.tagName === "code" ? code.properties?.className : undefined;
    if (Array.isArray(kind) && kind.includes("language-mermaid")) return <MermaidDiagram source={textOf(code!).trim()} />;
    return <pre {...rest}>{children}</pre>;
  },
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

export type MarkdownProps = { children: string; className?: string; bankRef?: string };

/** The renderer itself; `plugins` add formulas (components/markdown-math, loaded only where there are any). */
export function MarkdownBody({ children, className, bankRef, plugins }: MarkdownProps & { plugins?: { remark: PluggableList; rehype: PluggableList } }) {
  return (
    <div className={clsx("prose-zl", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, ...(plugins?.remark ?? [])]}
        rehypePlugins={[[rehypeSanitize, SCHEMA], headingIds, ...(plugins?.rehype ?? []), [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        urlTransform={safeUrl}
        components={bankRef ? bankComponents(bankRef) : components}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
