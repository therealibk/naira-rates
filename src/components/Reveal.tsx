"use client";

import { useEffect } from "react";

/**
 * Slides sections in as they scroll into view. Only elements that start below the fold are
 * hidden, and only once this script runs, so the page is fully visible without JavaScript.
 * The state lives in data-rv, which React never touches, so re-renders can't undo it.
 */
export function Reveal() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = [...document.querySelectorAll<HTMLElement>("[data-reveal]")].filter(
      (el) => el.getBoundingClientRect().top > innerHeight * 0.9,
    );
    // Siblings that arrive together (the three how-it-works cards) come in one after another.
    const groups = new Map<Element | null, number>();
    for (const el of els) {
      const i = groups.get(el.parentElement) ?? 0;
      groups.set(el.parentElement, i + 1);
      el.style.setProperty("--rv-i", String(i));
      el.dataset.rv = "pending";
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.rv = "shown";
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return null;
}
