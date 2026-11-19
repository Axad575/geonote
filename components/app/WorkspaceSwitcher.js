"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { usePopover } from "@/components/ui/usePopover";
import { useWorkspace } from "@/lib/workspace-store";
import { workspaceName } from "@/lib/workspaces";

// Переключатель рабочих пространств: личное + организации, приглашения, новая организация.
// tw — словарь workspaces, tm — роли участников
export function WorkspaceSwitcher({ lang, tw, roles }) {
  const { open, setOpen, ref } = usePopover();
  const { workspaces, current, invitations, switchTo } = useWorkspace();
  const pathname = usePathname();
  const router = useRouter();
  const name = (ws) => workspaceName(ws, tw, lang);

  function pick(id) {
    setOpen(false);
    if (id === current?.id) return;
    switchTo(id);
    // Страница проекта или записи из другого пространства станет недоступна — уходим к списку
    const m = /^\/[a-z]{2}\/(projects|records)\/[^/]+/.exec(pathname);
    if (m) router.push(`/${lang}/${m[1]}`);
  }

  return (
    <div ref={ref} className="relative mb-2">
      <button
        type="button"
        className="gn-btn w-full justify-between text-left"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`${tw.switcherLabel}: ${name(current)}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="min-w-0 flex-1 truncate font-semibold text-text">{name(current)}</span>
        {invitations.length > 0 && (
          <span className="rounded-full bg-danger px-1.5 text-[11px] font-semibold text-white" title={tw.invitations}>
            {invitations.length}
          </span>
        )}
        <span aria-hidden="true">▾</span>
      </button>

      {open && (
        <div className="gn-panel gn-popover left-0 right-auto w-[280px] p-1">
          <p className="m-0 px-2.5 pt-1.5 pb-1 text-[12px] font-semibold text-muted">{tw.spaces}</p>
          <ul className="m-0 list-none p-0" role="listbox" aria-label={tw.spaces}>
            {workspaces.map((ws) => {
              const on = ws.id === current?.id;
              const role = ws.members.find((m) => m.id === 1)?.role;
              return (
                <li key={ws.id} role="option" aria-selected={on}>
                  <button type="button" className={`gn-menu-item ${on ? "bg-accent-soft" : ""}`} onClick={() => pick(ws.id)}>
                    <span
                      aria-hidden="true"
                      className={`inline-flex size-6 flex-none items-center justify-center rounded-[6px] text-[11px] font-semibold ${
                        ws.kind === "personal" ? "bg-border text-text" : "bg-accent text-on-accent"
                      }`}
                    >
                      {name(ws).replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block leading-snug">{name(ws)}</span>
                      <span className="block text-[11px] text-muted">{roles[role] ?? ""}</span>
                    </span>
                    {on && (
                      <span aria-hidden="true" className="text-accent">
                        ✓
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="gn-menu-sep" />
          <Link href={`/${lang}/settings#invites`} className="gn-menu-item" onClick={() => setOpen(false)}>
            <span className="flex-1">{tw.invitations}</span>
            {invitations.length > 0 && (
              <span className="rounded-full bg-danger px-1.5 text-[11px] font-semibold text-white">{invitations.length}</span>
            )}
          </Link>
          <Link href={`/${lang}/settings#team`} className="gn-menu-item" onClick={() => setOpen(false)}>
            {tw.inviteColleagues}
          </Link>
          <Link href={`/${lang}/organizations/new`} className="gn-menu-item" onClick={() => setOpen(false)}>
            + {tw.create}
          </Link>
        </div>
      )}
    </div>
  );
}
