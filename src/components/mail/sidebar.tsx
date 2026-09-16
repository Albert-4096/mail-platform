"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Archive, Inbox, Send, Settings, SquarePen, Tag, Trash2, type LucideIcon } from "lucide-react";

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
  addresses: SidebarAddressOption[];
  addressFilter: string;
  onSelectAddressFilter: (value: string) => void;
}

const SYSTEM_LABEL_ICONS: Record<string, LucideIcon> = {
  Inbox: Inbox,
  Sent: Send,
  Archive: Archive,
  Trash: Trash2,
};

export function Sidebar({
  labels, activeLabelId, onSelectLabel, onCompose, onCreateLabel, accountLabel,
  addresses, addressFilter, onSelectAddressFilter,
}: SidebarProps) {
  const [newLabelName, setNewLabelName] = useState("");

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newLabelName.trim();
    if (!trimmed) return;
    onCreateLabel(trimmed);
    setNewLabelName("");
  }

  return (
    <nav
      aria-label="Mailboxes"
      className="flex h-full w-64 flex-col gap-6 border-r border-sidebar-border bg-sidebar p-4 text-sidebar-foreground"
    >
      <div className="flex items-center gap-3 border-b border-sidebar-border pb-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
          {(accountLabel ?? "?").charAt(0).toUpperCase()}
        </span>
        <Select
          aria-label="Switch inbox"
          value={addressFilter}
          onChange={(e) => onSelectAddressFilter(e.target.value)}
          className="h-9 border-transparent bg-transparent hover:border-sidebar-border"
        >
          <option value="all">All addresses</option>
          {addresses.map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
          <option value="unassigned">Unassigned</option>
        </Select>
        <Link
          href="/mail/settings"
          aria-label="Mail settings"
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/50"
        >
          <Settings className="size-4" />
        </Link>
      </div>

      <Button onClick={onCompose} className="w-full rounded-full shadow-sm">
        <SquarePen />
        Compose mail
      </Button>

      <ul className="flex flex-col gap-1">
        {labels.map((label) => {
          const Icon = SYSTEM_LABEL_ICONS[label.name] ?? Tag;
          const isActive = label.id === activeLabelId;
          return (
            <li key={label.id}>
              <button
                type="button"
                onClick={() => onSelectLabel(label.id)}
                className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50"
                }`}
              >
                <Icon className="size-4 shrink-0" />
                <span>{label.name}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <form onSubmit={handleCreate} aria-label="Create label" className="mt-auto flex gap-1.5 border-t border-sidebar-border pt-4">
        <Input
          aria-label="New label name"
          value={newLabelName}
          onChange={(e) => setNewLabelName(e.target.value)}
          placeholder="New label"
        />
        <Button type="submit" variant="outline" size="sm">
          Add
        </Button>
      </form>
    </nav>
  );
}
