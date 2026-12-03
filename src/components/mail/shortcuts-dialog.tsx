"use client";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

const GROUPS: { title: string; keys: [string[], string][] }[] = [
  {
    title: "Move around",
    keys: [
      [["j", "↓"], "Next conversation"],
      [["k", "↑"], "Previous conversation"],
      [["Enter", "o"], "Open conversation"],
      [["Esc"], "Back to the list, close a menu"],
      [["/"], "Search this folder"],
    ],
  },
  {
    title: "Act on the open conversation",
    keys: [
      [["r"], "Reply"],
      [["a"], "Reply all"],
      [["f"], "Forward"],
      [["e"], "Archive"],
      [["#", "Del"], "Delete"],
    ],
  },
  {
    title: "Write",
    keys: [
      [["c"], "New message"],
      [["Enter"], "Next field (To, Subject, message)"],
      [["Ctrl", "Enter"], "Send"],
      [["Esc"], "Close (twice to discard text)"],
    ],
  },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex animate-in items-center justify-center bg-[rgb(1_10_9/0.55)] p-4 fade-in-0 duration-150 supports-backdrop-filter:backdrop-blur-[5px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Keyboard shortcuts"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md animate-in overflow-hidden rounded-2xl border border-border bg-card fade-in-0 zoom-in-95 shadow-[0_25px_80px_rgb(0_0_0/0.35)] duration-150"
      >
        <div className="flex h-13 items-center justify-between bg-muted pr-3 pl-5">
          <h2 className="font-heading text-sm font-semibold">Keyboard shortcuts</h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="flex max-h-[70dvh] flex-col gap-5 overflow-y-auto px-5 py-4">
          {GROUPS.map((group) => (
            <section key={group.title}>
              <h3 className="mb-2 text-[11px] font-bold tracking-[0.12em] text-primary uppercase">{group.title}</h3>
              <dl className="flex flex-col gap-1.5">
                {group.keys.map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-4 text-sm">
                    <dt className="text-foreground">{label}</dt>
                    <dd className="flex shrink-0 gap-1">
                      {keys.map((k) => (
                        <kbd key={k} className="min-w-6 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center text-xs text-muted-foreground">
                          {k}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <p className="text-xs text-muted-foreground">Press ? to open or close this list.</p>
        </div>
      </div>
    </div>
  );
}
