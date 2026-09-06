"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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
  onCreateLabel: (name: string) => void;
}

export function Sidebar({ labels, activeLabelId, onSelectLabel, onCompose, onCreateLabel }: SidebarProps) {
  const [newLabelName, setNewLabelName] = useState("");

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newLabelName.trim();
    if (!trimmed) return;
    onCreateLabel(trimmed);
    setNewLabelName("");
  }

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
      <form onSubmit={handleCreate} aria-label="Create label" className="flex gap-1">
        <Input
          aria-label="New label name"
          value={newLabelName}
          onChange={(e) => setNewLabelName(e.target.value)}
          placeholder="New label"
        />
        <Button type="submit" variant="outline">Add</Button>
      </form>
    </nav>
  );
}
