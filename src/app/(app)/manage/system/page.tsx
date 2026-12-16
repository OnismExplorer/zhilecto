import { redirect } from "next/navigation";

/** 系统管理 moved to the administration console. */
export default function SystemPage() {
  redirect("/admin");
}
