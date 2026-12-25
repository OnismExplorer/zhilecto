/** Hands a text over to 拆题 on the AI page, in this tab only. */
const KEY = "zl_ai_material";
export const MATERIAL_MAX = 20_000;

export function handMaterial(text: string) {
  try {
    sessionStorage.setItem(KEY, text.slice(0, MATERIAL_MAX));
  } catch {
    // Without storage the page opens empty.
  }
}

export function takeMaterial(): string | null {
  try {
    const text = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return text;
  } catch {
    return null;
  }
}
