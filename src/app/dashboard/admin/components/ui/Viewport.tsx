"use client";

import { useEffect } from "react";

// Soft keyboards can shrink the visual viewport without changing CSS dvh (Safari, Chrome).
export default function Viewport() {
  useEffect(() => {
    const view = window.visualViewport;
    const space = document.querySelector<HTMLElement>(".admin-space");
    if (!view || !space) return;
    let frame = 0;
    function measure() {
      frame = 0;
      if (!view || !space) return;
      const keyboard = view.scale === 1 && window.innerHeight - view.height > 100;
      space.toggleAttribute("data-keyboard", keyboard);
      if (keyboard) {
        space.style.setProperty("--visible", `${view.height}px`);
        space.style.setProperty("--lift", `${Math.max(0, window.innerHeight - view.height - view.offsetTop)}px`);
        const field = document.activeElement;
        if (field?.matches("input, textarea, select") && space.contains(field)) {
          const r = field.getBoundingClientRect();
          if (r.top < view.offsetTop + 60 || r.bottom > view.offsetTop + view.height - 76)
            field.scrollIntoView({ block: "center" });
        }
      } else {
        space.style.removeProperty("--visible");
        space.style.removeProperty("--lift");
      }
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    view.addEventListener("resize", queue);
    space.addEventListener("focusin", queue);
    return () => {
      cancelAnimationFrame(frame);
      view.removeEventListener("resize", queue);
      space.removeEventListener("focusin", queue);
    };
  }, []);
  return null;
}
