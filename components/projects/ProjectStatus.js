"use client";

import { useState } from "react";
import { Tag } from "@/components/ui/Panel";
import { usePopover } from "@/components/ui/usePopover";
import { useProjects } from "@/lib/projects-store";
import { ME } from "@/lib/records";
import { useWorkspace } from "@/lib/workspace-store";

export const PROJECT_STATUSES = ["upcoming", "active", "done", "archived"];

// Менять статус может владелец или администратор пространства и руководитель проекта
export function useCanManageProject(p) {
  const { role } = useWorkspace();
  const isLead = p.members.some((m) => m.id === ME && m.role === "lead");
  return ["owner", "admin"].includes(role) || isLead;
}

// Статус проекта в шапке: у кого есть права — выпадающий список, у остальных — метка.
// tp — dict.projects, t — dict.project
export function ProjectStatus({ p, tp, t }) {
  const canManage = useCanManageProject(p);
  const { update } = useProjects();
  const { open, setOpen, ref } = usePopover();
  const [saved, setSaved] = useState(false);
  const tone = p.status === "active" ? "accent" : undefined;

  if (!canManage) return <Tag tone={tone}>{tp.statuses[p.status]}</Tag>;

  const choose = (status) => {
    setOpen(false);
    if (status === p.status) return;
    update(p.id, { status });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div ref={ref} className="relative flex items-center gap-2">
      <button
        type="button"
        className={`gn-tag cursor-pointer bg-transparent font-[inherit] hover:bg-bg ${tone === "accent" ? "border-accent text-accent" : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`${t.changeStatus}: ${tp.statuses[p.status]}`}
        title={t.changeStatus}
        onClick={() => setOpen((o) => !o)}
      >
        {tp.statuses[p.status]} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul className="gn-panel gn-popover left-0 right-auto m-0 w-[200px] list-none p-1" role="menu" aria-label={t.changeStatus}>
          {PROJECT_STATUSES.map((s) => (
            <li key={s} role="none">
              <button type="button" role="menuitemradio" aria-checked={s === p.status} className="gn-menu-item" onClick={() => choose(s)}>
                <span className="w-4 flex-none text-accent" aria-hidden="true">
                  {s === p.status ? "✓" : ""}
                </span>
                {tp.statuses[s]}
              </button>
            </li>
          ))}
        </ul>
      )}
      <span className="text-[12px] text-accent" role="status">
        {saved ? t.statusSaved : ""}
      </span>
    </div>
  );
}
