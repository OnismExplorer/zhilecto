import { redirect } from "next/navigation";

/** 投稿审核 moved to the administration console. */
export default function ReviewPage() {
  redirect("/admin/contributions");
}
