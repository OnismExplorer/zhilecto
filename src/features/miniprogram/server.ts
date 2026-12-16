import "server-only";
import { headers } from "next/headers";
import { MINI_PROGRAM_AGENT } from "./bridge";

/** This request comes from the WeChat mini program's web-view. */
export async function isMiniProgramRequest() {
  return MINI_PROGRAM_AGENT.test((await headers()).get("user-agent") ?? "");
}
