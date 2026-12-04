"use client";

import { useEffect } from "react";
import { createTabTitleController } from "@/lib/tab-title";

// Swaps the tab title while the visitor is on another tab, says welcome back
// when they return, then restores the real page title. Renders nothing.
export function TabTitle() {
  useEffect(() => {
    const controller = createTabTitleController(document);
    document.addEventListener("visibilitychange", controller.onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", controller.onVisibilityChange);
      controller.dispose();
    };
  }, []);

  return null;
}
