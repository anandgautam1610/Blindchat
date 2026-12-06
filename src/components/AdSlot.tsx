"use client";

import React, { useEffect, useRef } from "react";
import { Megaphone } from "lucide-react";

interface AdSlotProps {
  id: "ad-slot-left" | "ad-slot-right" | "ad-slot-mobile";
  variant: "sidebar" | "mobile";
  className?: string;
}

export function AdSlot({ id, variant, className = "" }: AdSlotProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (variant !== "sidebar") return;
    const container = containerRef.current;
    if (!container) return;

    container.innerHTML = "";

    const iframe = document.createElement("iframe");
    iframe.title = `Advertisement (${id})`;
    iframe.width = "160";
    iframe.height = "600";
    iframe.setAttribute("scrolling", "no");
    iframe.setAttribute("frameborder", "0");
    iframe.style.border = "none";
    iframe.style.overflow = "hidden";
    iframe.style.display = "block";
    iframe.style.width = "160px";
    iframe.style.height = "600px";
    iframe.style.background = "transparent";

    container.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 160px;
        height: 600px;
        overflow: hidden;
        background: transparent;
      }
    </style>
  </head>
  <body>
    <script>
      atOptions = {
        'key' : 'd99f5d51a2fad6c43cbb6c9e733c071c',
        'format' : 'iframe',
        'height' : 600,
        'width' : 160,
        'params' : {}
      };
    </script>
    <script data-cfasync="false" src="https://bicea.org/22/d99f5d51a2fad6c43cbb6c9e733c071c"></script>
  </body>
</html>`);
      doc.close();
    }

    return () => {
      container.innerHTML = "";
    };
  }, [id, variant]);

  if (variant === "mobile") {
    return (
      <aside
        id={id}
        aria-label="Advertisement"
        className={`w-full rounded-xl border border-slate-800/80 bg-[#111827]/75 px-4 py-2.5 backdrop-blur-sm ${className}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400">
              <Megaphone className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-slate-300">
                Sponsored Placement
              </p>
              <p className="truncate text-[11px] text-slate-500">
                320×50 Mobile Banner · Ad Container Ready
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            Ad
          </span>
        </div>
      </aside>
    );
  }

  return (
    <aside
      id={id}
      aria-label="Advertisement"
      className={`flex items-center justify-center overflow-hidden rounded-xl bg-[#111827]/40 ${className}`}
    >
      <div
        ref={containerRef}
        className="flex h-[600px] w-[160px] items-center justify-center overflow-hidden"
      />
    </aside>
  );
}
