"use client";
import { Button } from "@/components/ui/button";

export interface SidebarLabel {
  id: string;
  name: string;
  isSystem: boolean;
}

export interface SidebarProps {
  labels: SidebarLabel[];
  activeLabelId: string;
  onSelectLabel: (labelId: string) => void;
  onCompose: () => void;
}

export function Sidebar({ labels, activeLabelId, onSelectLabel, onCompose }: SidebarProps) {
  return (
    <nav aria-label="Mailboxes" className="flex w-56 flex-col gap-2 border-r p-3">
      <Button onClick={onCompose}>Compose</Button>
      <ul className="flex flex-col gap-1">
        {labels.map((label) => (
          <li key={label.id}>
            <button
              className={`w-full rounded px-2 py-1 text-left ${label.id === activeLabelId ? "bg-muted font-medium" : ""}`}
              onClick={() => onSelectLabel(label.id)}
            >
              {label.name}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
