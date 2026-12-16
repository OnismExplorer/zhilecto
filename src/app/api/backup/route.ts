import { attachmentName, jsonError, PRIVATE_HEADERS, routeUser } from "@/lib/http";
import { exportBackup, exportBackupStream } from "@/features/import-export/backup-service";
import { ActionFailure } from "@/lib/action";
import { claimArchiveJob } from "@/lib/archive-job";

/**
 * Full backup of the signed-in user's data from one consistent snapshot:
 * a ZIP with backup.json and the attachments (default), or `?format=json` for the JSON alone.
 */
export async function GET(request: Request) {
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  let release: (() => void) | undefined;
  try {
    release = claimArchiveJob();
    if (new URL(request.url).searchParams.get("format") === "json") {
      const json = await exportBackup(user.id);
      release();
      return new Response(json, {
        headers: {
          ...PRIVATE_HEADERS,
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": attachmentName("zhilecto-backup", "json"),
        },
      });
    }
    const stream = await exportBackupStream(user.id, release);
    return new Response(stream, {
      headers: {
        ...PRIVATE_HEADERS,
        "Content-Type": "application/zip",
        "Content-Disposition": attachmentName("zhilecto-backup", "zip"),
      },
    });
  } catch (error) {
    release?.();
    if (error instanceof ActionFailure) return jsonError(error.code === "CONFLICT" ? 409 : 422, error.code, error.message);
    throw error;
  }
}
