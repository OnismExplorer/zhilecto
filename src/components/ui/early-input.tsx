"use client";

import { useEffect } from "react";

type Field = HTMLInputElement | HTMLTextAreaElement;
type Tracked = Field & { _valueTracker?: { setValue(value: string): void } };
type Typed = { value: string; before: string; from: number | null; to: number | null };

const TEXT = "input:not([type=hidden], [type=file], [type=checkbox], [type=radio]), textarea";
/** The app's file fields empty themselves once they have passed the files on: any left were not seen. */
const FILES = "input[type=file]";

/** What React rendered the field with; null until it has taken the field over. */
function propsOf(field: Field): { value?: unknown; onChange?: unknown } | null {
  const key = Object.keys(field).find((k) => k.startsWith("__reactProps$"));
  return key ? (field as unknown as Record<string, object>)[key] : null;
}

const plain = (value: unknown) => String(value).replace(/\r\n?/g, "\n");

/** Tells React about the text as if it had just been typed. */
function hand(field: Field) {
  // React ignores an event that leaves the last value it saw unchanged.
  (field as Tracked)._valueTracker?.setValue(`${field.value}\0`);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Keeps what was typed or chosen while React was not listening: before a page's scripts have
 * arrived, and from the start of a page transition until the browser gets to its update. React
 * leaves such text in the field, but the state behind it stays empty, and the next render puts
 * the empty value back. (A file lost that way could not even be chosen again: the browser
 * reports no change for the same file.)
 */
export function EarlyInput() {
  useEffect(() => {
    let timer = 0;
    let handing = false;
    /** Typed before React took the field over. A form may render again in the same moment, so the field alone is not enough. */
    const typed = new Map<Field, Typed>();
    const note = (field: Field) => {
      if (field.value === field.defaultValue) typed.delete(field);
      else typed.set(field, { value: field.value, before: field.defaultValue, from: field.selectionStart, to: field.selectionEnd });
    };
    /** Hands over all fields React does not know about; true if there were any. */
    const check = (except?: EventTarget | null) => {
      if (handing) return false;
      handing = true;
      let found = false;
      for (const field of document.querySelectorAll<Field>(TEXT)) {
        const props = propsOf(field);
        if (!props) {
          note(field);
          continue;
        }
        const early = typed.get(field);
        typed.delete(field);
        if (field === except || props.value === undefined || props.value === null || !props.onChange) continue;
        if (early && field.value === early.before) {
          // Already put back to what the server sent: the text goes in again.
          field.value = early.value;
          if (document.activeElement === field && early.from !== null) field.setSelectionRange(early.from, early.to);
        } else if (field.value === field.defaultValue || plain(props.value) === field.value) continue;
        found = true;
        hand(field);
      }
      for (const field of document.querySelectorAll<HTMLInputElement>(FILES)) {
        if (field === except || !field.files?.length || !propsOf(field)) continue;
        found = true;
        field.dispatchEvent(new Event("change", { bubbles: true }));
      }
      handing = false;
      return found;
    };
    // An event handed over too early is lost like the first one: try again for a while.
    const watch = (until: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const found = check();
        if (performance.now() < until || (found && performance.now() < until + 5000)) watch(until);
      }, 100);
    };
    // Parts of the first page are taken over one after another.
    const loaded = performance.now() + 15_000;
    const onEvent = (e: Event) => {
      if (handing) return;
      // This event renders the form again: the other fields have to be known before that.
      check(e.target);
      watch(Math.max(loaded, performance.now()));
    };
    const onSelection = () => {
      const field = document.activeElement as Field | null;
      const early = field && typed.get(field);
      if (early && field.value === early.value) Object.assign(early, { from: field.selectionStart, to: field.selectionEnd });
    };
    window.addEventListener("input", onEvent, true);
    window.addEventListener("change", onEvent, true);
    document.addEventListener("selectionchange", onSelection, true);
    check();
    watch(loaded);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("input", onEvent, true);
      window.removeEventListener("change", onEvent, true);
      document.removeEventListener("selectionchange", onSelection, true);
    };
  }, []);
  return null;
}
