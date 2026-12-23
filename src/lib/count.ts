/** 1234 → "1,234"; 12345 → "1.2 万"; 120000000 → "1.2 亿". */
export const compactCount = (n: number) =>
  n < 10_000 ? n.toLocaleString("zh-CN") : n < 99_950_000 ? `${(n / 10_000).toFixed(n < 995_000 ? 1 : 0)} 万` : `${(n / 100_000_000).toFixed(1)} 亿`;
