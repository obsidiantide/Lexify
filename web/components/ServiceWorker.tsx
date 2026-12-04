"use client";

import { useEffect } from "react";
import { registerServiceWorker } from "@/lib/offline";

/** Registers public/sw.js once the page has loaded. Renders nothing. */
export function ServiceWorker() {
  useEffect(() => registerServiceWorker(), []);
  return null;
}
