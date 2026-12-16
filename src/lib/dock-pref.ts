/**
 * Whether the phone's tool dock is shown on this device (it can be put away from the dock itself
 * and brought back in 设置 → 外观与阅读). Kept in localStorage; on by default.
 */
export const DOCK_KEY = "zl:dock";
export const DOCK_EVENT = "zl:dock-pref";

export function readDockOn(): boolean {
  try {
    return localStorage.getItem(DOCK_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setDockOn(on: boolean) {
  try {
    if (on) localStorage.removeItem(DOCK_KEY);
    else localStorage.setItem(DOCK_KEY, "off");
  } catch {
    /* storage unavailable: this page still follows the choice */
  }
  window.dispatchEvent(new CustomEvent(DOCK_EVENT, { detail: on }));
}
