/**
 * Study just happened (a rating, a card, an exam handed in): the reward layer settles what it
 * earned right away instead of waiting for the next page.
 */
export const STUDY_EVENT = "zl:study";

export function noteStudy() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(STUDY_EVENT));
}
