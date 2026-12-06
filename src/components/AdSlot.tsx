"use client";

import React from "react";
import { Megaphone } from "lucide-react";

interface AdSlotProps {
  id: "ad-slot-left" | "ad-slot-right" | "ad-slot-mobile";
  variant: "sidebar" | "mobile";
  className?: string;
}

export function AdSlot({ id, variant, className = "" }: AdSlotProps) {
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
      className={`flex flex-col justify-between rounded-2xl border border-slate-800/80 bg-[#111827]/70 p-4 backdrop-blur-sm ${className}`}
    >
      <div className="flex items-center justify-between">
        <span className="rounded-full border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
          Ad
        </span>
        <span className="text-[11px] text-slate-500">160×600</span>
      </div>

      <div className="my-auto flex flex-col items-center justify-center py-12 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/20 bg-indigo-500/10 text-indigo-400">
          <Megaphone className="h-5 w-5" />
        </div>
        <p className="text-xs font-medium text-slate-300">Ad Space</p>
        <p className="mt-1 max-w-[140px] text-[11px] leading-relaxed text-slate-500">
          Non-intrusive sidebar placement ({id})
        </p>
      </div>

      <div className="border-t border-slate-800/80 pt-3 text-center text-[10px] text-slate-500">
        Keeps BlindChat free
      </div>
    </aside>
  );
}
