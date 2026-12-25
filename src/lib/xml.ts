export type Xml = { name: string; attrs: Record<string, string>; children: Xml[]; text: string };
const entity = (s: string) =>
  s.replace(/&(lt|gt|amp|quot|apos|#x[0-9a-f]+|#\d+);/gi, (whole, e: string) => {
    const named: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return named[e.toLowerCase()] ?? (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole);
  });

/** Elements, attributes and text (pure): enough for package and Office files. Declarations are skipped, never followed. */
export function parseXml(source: string): Xml {
  const root: Xml = { name: "", attrs: {}, children: [], text: "" };
  const stack = [root];
  for (const m of source.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      if (stack.length < 2 || top.name !== m[2]) throw new Error(`标签 ${m[2]} 不匹配`);
      stack.pop();
    } else if (m[3]) {
      const node: Xml = { name: m[3], attrs: Object.fromEntries([...m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [a[1], entity(a[2] ?? a[3])])), children: [], text: "" };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6]) top.text += entity(m[6]);
  }
  if (stack.length !== 1 || root.children.length !== 1) throw new Error("文件不完整");
  return root.children[0];
}
/** Children along a path of names, e.g. "judging/testset". */
export const all = (node: Xml | undefined, path: string): Xml[] => path.split("/").reduce<Xml[]>((nodes, name) => nodes.flatMap((n) => n.children.filter((c) => c.name === name)), node ? [node] : []);
export const one = (node: Xml | undefined, path: string): Xml | undefined => all(node, path)[0];
