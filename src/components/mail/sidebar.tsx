"use client";
import { useState } from "react";
import Link from "next/link";
import { cn } from "cn";
import { Archive, Inbox, Keyboard, Plus, Send, Settings, SquarePen, Tag, Trash2, X, type LucideIcon } from "lucide-react";
import { avatarHue } from "@/lib/mail/display";

export interface SidebarLabel {
  id: string;
  name: string;
  isSystem: boolean;
}

export interface SidebarAddressOption {
  id: string;
  label: string;
}

export interface SidebarProps {
  labels: SidebarLabel[];
  activeLabelId: string;
  onSelectLabel: (labelId: string) => void;
  onCompose: () => void;
  onCreateLabel: (name: string) => void;
  accountLabel?: string;
  accountName?: string;
  addresses: SidebarAddressOption[];
  addressFilter: string;
  onSelectAddressFilter: (value: string) => void;
  // Mail to unregistered addresses goes to the admin, so only the admin has it.
  showUnassigned?: boolean;
  open?: boolean;
  onClose?: () => void;
  onShowShortcuts?: () => void;
}

const SYSTEM_LABEL_ICONS: Record<string, LucideIcon> = {
  Inbox: Inbox,
  Sent: Send,
  Archive: Archive,
  Trash: Trash2,
};

function SpaceBadge({ text, hue }: { text: string; hue: number | null }) {
  return (
    <span
      aria-hidden
      style={hue === null ? undefined : { "--hue": hue } as React.CSSProperties}
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-md border text-[11px] font-semibold",
        hue === null
          ? "border-sidebar-primary/50 bg-sidebar-primary/10 text-sidebar-primary"
          : "border-[hsl(var(--hue)_60%_70%/0.5)] bg-[hsl(var(--hue)_60%_70%/0.1)] text-[hsl(var(--hue)_65%_75%)]",
      )}
    >
      {text}
    </span>
  );
}

export function Sidebar({
  labels, activeLabelId, onSelectLabel, onCompose, onCreateLabel, accountLabel, accountName,
  addresses, addressFilter, onSelectAddressFilter, showUnassigned = true, open = false, onClose, onShowShortcuts,
}: SidebarProps) {
  const [newLabelName, setNewLabelName] = useState("");
  const [addingLabel, setAddingLabel] = useState(false);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newLabelName.trim();
    if (!trimmed) return;
    onCreateLabel(trimmed);
    setNewLabelName("");
    setAddingLabel(false);
  }

  const spaces = [
    { id: "all", label: "All addresses", badge: "A", hue: null },
    ...addresses.map((a) => ({ id: a.id, label: a.label, badge: a.label.charAt(0).toUpperCase(), hue: avatarHue(a.label) })),
    ...(showUnassigned ? [{ id: "unassigned", label: "Unassigned", badge: "?", hue: 30 }] : []),
  ];

  const itemClass = (active: boolean) => cn(
    "flex h-9 w-full min-w-0 items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors",
    active
      ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_2px_0_var(--sidebar-primary)]"
      : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
  );

  return (
    <>
      <div
        aria-hidden
        onClick={onClose}
        className={cn("fixed inset-0 z-30 bg-black/50 md:hidden", open ? "block" : "hidden")}
      />
      <nav
        aria-label="Mailboxes"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col overflow-y-auto px-4 pt-6 pb-4 text-sidebar-foreground transition-transform duration-200 ease-out md:static md:translate-x-0",
          "bg-[radial-gradient(circle_at_20%_0%,#17413b_0%,transparent_35%),linear-gradient(165deg,#0b2a28_0%,var(--sidebar)_50%,#091d28_100%)]",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center gap-2.5 px-2 pb-6">
          <span className="grid size-8 -rotate-3 place-items-center rounded-[10px] bg-sidebar-primary text-sidebar-primary-foreground shadow-[0_0_24px_rgb(183_232_115/0.25)]">
            <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
              <path d="M2.5 20.5L9 3.5L15.5 20.5L11.9 20.5L9 12.915L6.1 20.5Z" fill="currentColor" />
              <path d="M17.25 17.25h4.5v3.25h-4.5Z" fill="currentColor" opacity="0.55" />
            </svg>
          </span>
          <span className="font-heading text-lg font-bold tracking-tight text-sidebar-accent-foreground">Mail</span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close menu"
              className="ml-auto grid size-9 place-items-center rounded-lg hover:bg-sidebar-accent md:hidden"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onCompose}
          className="flex h-11 items-center gap-2.5 rounded-xl border border-white/12 bg-white/9 px-3.5 text-sm font-semibold text-white shadow-[0_8px_24px_rgb(0_0_0/0.1)] transition-colors hover:bg-white/14"
        >
          <SquarePen className="size-4" />
          Compose
          <kbd className="ml-auto rounded border border-current px-1.5 text-[10px] font-normal opacity-50">C</kbd>
        </button>

        <ul className="mt-5 mb-6 flex flex-col gap-1">
          {labels.map((label) => {
            const Icon = SYSTEM_LABEL_ICONS[label.name] ?? Tag;
            return (
              <li key={label.id}>
                <button
                  type="button"
                  onClick={() => onSelectLabel(label.id)}
                  aria-current={label.id === activeLabelId ? "page" : undefined}
                  className={itemClass(label.id === activeLabelId)}
                >
                  <Icon className="size-4 shrink-0" />
                  <span className="truncate">{label.name}</span>
                </button>
              </li>
            );
          })}
          <li>
            {addingLabel ? (
              <form onSubmit={handleCreate} aria-label="Create label" className="flex items-center gap-2 px-2 pt-1">
                <input
                  aria-label="New label name"
                  autoFocus
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setAddingLabel(false)}
                  placeholder="Label name"
                  className="h-8 min-w-0 flex-1 rounded-md border border-sidebar-border bg-white/5 px-2.5 text-sm text-sidebar-accent-foreground outline-none placeholder:text-sidebar-foreground/60 focus:border-sidebar-ring"
                />
                <button type="submit" className="h-8 rounded-md px-2 text-xs font-semibold text-sidebar-primary hover:bg-sidebar-accent">
                  Add
                </button>
              </form>
            ) : (
              <button type="button" onClick={() => setAddingLabel(true)} className={cn(itemClass(false), "text-sidebar-foreground/70")}>
                <Plus className="size-4 shrink-0" />
                <span>New label</span>
              </button>
            )}
          </li>
        </ul>

        <p id="spaces-heading" className="px-3 pb-2 text-[11px] font-semibold tracking-[0.12em] text-[#7a948e] uppercase">
          Addresses
        </p>
        <ul aria-labelledby="spaces-heading" className="flex flex-col gap-0.5">
          {spaces.map((space) => (
            <li key={space.id}>
              <button
                type="button"
                onClick={() => onSelectAddressFilter(space.id)}
                aria-pressed={addressFilter === space.id}
                className={cn(itemClass(addressFilter === space.id), "h-10 gap-2.5 px-2.5 text-[13px]")}
              >
                <SpaceBadge text={space.badge} hue={space.hue} />
                <span className="truncate">{space.label}</span>
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-auto flex items-center gap-2.5 border-t border-sidebar-border px-1.5 pt-4">
          <span className="relative grid size-8 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-[#58746d] to-[#263e39] text-xs font-semibold text-white">
            {(accountName ?? accountLabel ?? "?").charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-[13px] font-semibold text-sidebar-accent-foreground">{accountName ?? "Account"}</strong>
            <small className="block truncate text-xs text-sidebar-foreground/80">{accountLabel}</small>
          </span>
          {onShowShortcuts && (
            <button
              type="button"
              onClick={onShowShortcuts}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="hidden size-9 shrink-0 place-items-center rounded-lg transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:grid"
            >
              <Keyboard className="size-4" />
            </button>
          )}
          <Link
            href="/mail/settings"
            aria-label="Mail settings"
            className="grid size-9 shrink-0 place-items-center rounded-lg transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <Settings className="size-4" />
          </Link>
        </div>
      </nav>
    </>
  );
}
