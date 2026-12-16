import { z } from "zod";

/**
 * Runs in the browser before the app becomes interactive.
 *
 * Zod probes for `new Function` on its first parse to decide whether to compile validators. The
 * page's Content Security Policy forbids eval, so the probe would fail (harmlessly) and send a
 * violation report each time. Tell Zod up front not to try.
 */
z.config({ jitless: true });
