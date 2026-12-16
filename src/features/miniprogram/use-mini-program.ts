"use client";

import { useSyncExternalStore } from "react";
import { inMiniProgram } from "./bridge";

const subscribe = () => () => {};

/** True inside the mini program's web-view (false while rendering on the server). */
export function useInMiniProgram() {
  return useSyncExternalStore(subscribe, inMiniProgram, () => false);
}
