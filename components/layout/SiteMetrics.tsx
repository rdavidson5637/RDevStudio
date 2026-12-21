"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

function beforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  if (navigator.webdriver) return null;
  return event;
}

// Real-visitor Core Web Vitals. Bots and headless browsers (smoke tests,
// Lighthouse runs) are dropped so they don't skew the numbers.
function beforeSendVitals<T>(data: T): T | null {
  if (navigator.webdriver) return null;
  return data;
}

export function SiteMetrics() {
  return (
    <>
      <Analytics beforeSend={beforeSend} />
      <SpeedInsights beforeSend={beforeSendVitals} />
    </>
  );
}
