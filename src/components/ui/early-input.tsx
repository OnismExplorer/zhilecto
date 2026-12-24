"use client";

import { useEffect } from "react";

type Field = HTMLInputElement | HTMLTextAreaElement;
type Tracked = Field & { _valueTracker?: { setValue(value: string): void } };
type Typed = { value: string; before: string; from: number | null; to: number | null; tries: number };

const TEXT = "input:not([type=hidden], [type=file], [type=checkbox], [type=radio]), textarea";
/** The app's file fields empty themselves once they have passed the files on: any left were not seen. */
const FILES = "input[type=file]";

/** What React rendered the field with; null until it has taken the field over. */
function propsOf(field: Field): { value?: unknown; onChange?: unknown } | null {
  const key = Object.keys(field).find((k) => k.startsWith("__reactProps$"));
  return key ? (field as unknown as Record<string, object>)[key] : null;
}

const textOf = (field: Field) => ({ value: field.value, from: field.selectionStart, to: field.selectionEnd });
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
    /** Typed while the page loads, until React has it. A form may render again before that, so the field alone is not enough. */
    const typed = new Map<Field, Typed>();
    const note = (field: Field) => {
      const before = plain(propsOf(field)?.value ?? field.defaultValue);
      if (field.value === before) typed.delete(field);
      else typed.set(field, { ...textOf(field), before, tries: 0 });
    };
    /** Hands over all fields React does not know about; true if there were any. */
    const check = (except?: EventTarget | null) => {
      if (handing) return false;
      handing = true;
      const typing = except instanceof HTMLElement && except.matches(TEXT) ? (except as Field) : null;
      const current = typing?.value ?? "";
      // All of them first: handing over one renders its form again, which empties the others.
      const lost: [Field, ReturnType<typeof textOf>][] = [];
      for (const field of document.querySelectorAll<Field>(TEXT)) {
        const props = propsOf(field);
        if (!props) {
          note(field);
          continue;
        }
        const early = typed.get(field);
        if (field === except) continue;
        if (props.value === undefined || props.value === null || !props.onChange) typed.delete(field);
        else if (plain(props.value) !== field.value) {
          if (field.value !== field.defaultValue) lost.push([field, textOf(field)]);
        } else if (early && field.value === early.before && early.tries++ < 20) lost.push([field, early]); // put back already
        else typed.delete(field); // React has it
      }
      let found = lost.length > 0;
      for (const [field, { value, from, to }] of lost) {
        if (field.value !== value) {
          field.value = value;
          if (document.activeElement === field && from !== null) field.setSelectionRange(from, to);
        }
        hand(field);
      }
      // The field being typed in as well: React is about to look at it.
      if (typing && typing.value !== current) {
        typing.value = current;
        (typing as Tracked)._valueTracker?.setValue(`${current}\0`);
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
      if (performance.now() < loaded && e.target instanceof HTMLElement && e.target.matches(TEXT)) note(e.target as Field);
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
