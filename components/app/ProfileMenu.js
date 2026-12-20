"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUnreadTickets } from "@/lib/api/client";
import { usePopover } from "@/components/ui/usePopover";
import { useWorkspace } from "@/lib/workspace-store";
import { workspaceName } from "@/lib/workspaces";
import { signOut } from "@/lib/auth-actions";
import { Avatar } from "@/components/ui/Avatar";

const ICONS = {
  user: "M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
  records: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5",
  projects: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  team: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6",
  help: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
};

function Icon({ name }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-muted">
      <path d={ICONS[name]} />
    </svg>
  );
}

// t — словарь profileMenu, tw — workspaces, roles — названия ролей
export function ProfileMenu({ lang, t, tw, roles }) {
  const { open, setOpen, ref } = usePopover();
  const { account, current, role, invitations } = useWorkspace();
  const pathname = usePathname();
  const unread = useUnreadTickets();

  // Переход Next.js на ту же страницу с другим #якорем не вызывает hashchange,
  // поэтому на текущей странице меняем якорь сами — браузер пришлёт событие,
  // и настройки переключат раздел.
  const onItemClick = (e, href) => {
    setOpen(false);
    const [path, hash] = href.split("#");
    if (hash && path === pathname) {
      e.preventDefault();
      window.history.pushState(window.history.state, "", `#${hash}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
  };
  const close = () => setOpen(false);

  const item = (href, icon, label, count = 0) => (
    <li>
      <Link href={href} className="gn-menu-item" onClick={(e) => onItemClick(e, href)}>
        <Icon name={icon} />
        <span className="flex-1">{label}</span>
        {count > 0 && <span className="rounded-full bg-danger px-1.5 text-[11px] font-semibold text-white">{count}</span>}
      </Link>
    </li>
  );

  return (
    <div ref={ref} className="relative flex-none">
      <button
        type="button"
        aria-label={t.open}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex size-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 ${
          open ? "outline-2 outline-offset-2 outline-accent" : ""
        }`}
      >
        {account ? (
          <Avatar avatar={account.avatar} name={account.name} email={account.email} size={28} />
        ) : (
          <span className="gn-placeholder size-7 rounded-full" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div className="gn-panel gn-popover w-[260px] p-1">
          <div className="flex items-center gap-2.5 px-2.5 pt-2 pb-2.5">
            <Avatar avatar={account?.avatar} name={account?.name || t.name} email={account?.email} size={36} />
            <div className="min-w-0">
              <p className="m-0 truncate font-semibold">{account?.name || t.name}</p>
              <p className="m-0 truncate text-muted">{account?.email || t.email}</p>
            </div>
          </div>
          <p className="m-0 mx-2.5 mb-1 rounded-[6px] bg-accent-soft px-2 py-1 text-[12px]">
            {workspaceName(current, tw, lang)} · {roles[role]}
          </p>

          <div className="gn-menu-sep" />
          <ul className="m-0 list-none p-0">
            {item(`/${lang}/settings#profile`, "user", t.profile)}
            {item(`/${lang}/records`, "records", t.myRecords)}
            {item(`/${lang}/projects`, "projects", t.myProjects)}
          </ul>

          <div className="gn-menu-sep" />
          <ul className="m-0 list-none p-0">
            {item(`/${lang}/settings#organization`, "team", t.organization)}
            <li>
              <Link href={`/${lang}/settings#invites`} className="gn-menu-item" onClick={(e) => onItemClick(e, `/${lang}/settings#invites`)}>
                <Icon name="mail" />
                <span className="flex-1">{tw.invitations}</span>
                {invitations.length > 0 && (
                  <span className="rounded-full bg-danger px-1.5 text-[11px] font-semibold text-white">{invitations.length}</span>
                )}
              </Link>
            </li>
            {item(`/${lang}/settings`, "settings", t.settings)}
            {item(`/${lang}/tickets`, "help", t.support, unread)}
          </ul>

          <div className="gn-menu-sep" />
          <ul className="m-0 list-none p-0">
            <li>
              {/* Выход: сервер удаляет cookie сессии и ведёт на страницу входа */}
              <button type="button" className="gn-menu-item w-full !text-danger" onClick={() => { close(); signOut(lang); }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
                  <path d={ICONS.logout} />
                </svg>
                {t.logout}
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
