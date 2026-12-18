"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { StatusTag } from "./Status";

const TABS = {
  all: () => true,
  active7: (u) => u.active7 && u.status === "active",
  unverified: (u) => u.status === "unverified",
  blocked: (u) => u.status === "blocked",
  developers: (u) => u.system === "developer",
};
const STATUS_TONE = { active: "ok", unverified: "warn", blocked: "bad" };

const initials = (name) =>
  name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("");

// Что можно сделать, решает сервер; здесь прячем заведомо недоступное.
// Разработчика нельзя заблокировать или открыть — сначала снять роль; себя менять нельзя.
function UserActions({ u, t, tl, onAction }) {
  if (u.me) return <p className="m-0 text-muted">{tl.self}</p>;
  const dev = u.system === "developer";
  const blocked = u.status === "blocked";
  const btn = (kind, label, danger) => (
    <button type="button" className={`gn-btn ${danger ? "!border-danger !text-danger" : ""}`} onClick={() => onAction(kind, u)}>
      {label}
    </button>
  );
  return (
    <>
      {!dev && !blocked && btn("impersonate", tl.actions.impersonate.button)}
      {u.sessions > 0 && btn("endSessions", t.card.endSessions)}
      {!dev && !blocked && btn("grant", tl.actions.grant.button)}
      {dev && !u.fixedRole && btn("revoke", tl.actions.revoke.button, true)}
      {dev && u.fixedRole && <p className="m-0 text-[12px] text-muted">{tl.fixedRole}</p>}
      {!dev && (blocked ? btn("unblock", t.card.unblock) : btn("block", t.card.block, true))}
    </>
  );
}

// users — пользователи с готовой подписью seenLabel; orgs — { id: название }.
// Без onAction — демо: кнопки меняют только список на экране. С onAction (режим сервера) —
// onAction(вид, пользователь) открывает диалог; tl — dict.dev.live. Способа входа, тикетов
// и подтверждения почты на сервере пока нет — эти поля скрыты.
export function UsersView({ lang, t, tl, users: initial, orgs, onAction }) {
  const live = Boolean(onAction);
  const [demoUsers, setUsers] = useState(initial);
  const users = live ? initial : demoUsers;
  const tabs = Object.keys(TABS).filter((id) => !live || id !== "unverified");
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [org, setOrg] = useState("");
  const [login, setLogin] = useState("");
  const [selectedId, setSelectedId] = useState(initial[0]?.id);
  const [notice, setNotice] = useState("");

  const n = new Intl.NumberFormat(lang);
  const q = query.trim().toLowerCase();
  const visible = users
    .filter(TABS[tab])
    .filter((u) => !org || u.orgs.some(([id]) => id === org))
    .filter((u) => !login || u.login === login)
    .filter((u) => !q || `${u.name} ${u.email} ${u.phone} ${u.id}`.toLowerCase().includes(q));
  const selected = users.find((u) => u.id === selectedId);

  // Роль: разработчик — системная; иначе роль в первой организации
  const roleOf = (u) => (u.system === "developer" ? "developer" : u.orgs[0]?.[1]);

  const update = (id, patch) => setUsers((list) => list.map((u) => (u.id === id ? { ...u, ...patch } : u)));
  const say = (text) => {
    setNotice(text);
    setTimeout(() => setNotice(""), 2500);
  };

  return (
    <main className="flex flex-col gap-3 p-4">
      <div>
        <PageHeader
          title={t.title}
          meta={n.format(users.length)}
          actions={
            <button type="button" className="gn-btn" disabled>
              {t.export}
            </button>
          }
        />
        <Tabs
          items={tabs.map((id) => ({ id, label: t.tabs[id], count: users.filter(TABS[id]).length }))}
          value={tab}
          onChange={setTab}
          label={t.title}
        />
      </div>

      <div className="flex items-start gap-3">
        <section className="gn-panel min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 p-3">
            <SearchInput label={t.search} value={query} onChange={setQuery} className="w-[240px]" />
            <FilterSelect
              label={t.anyOrg}
              value={org}
              onChange={setOrg}
              options={[{ value: "", label: t.anyOrg }, ...Object.entries(orgs).map(([value, label]) => ({ value, label }))]}
            />
            {!live && (
              <FilterSelect
                label={t.anyLogin}
                value={login}
                onChange={setLogin}
                options={[{ value: "", label: t.anyLogin }, ...Object.entries(t.loginMethods).map(([value, label]) => ({ value, label }))]}
              />
            )}
            <span className="ml-auto text-muted">{fill(t.shown, { n: visible.length, total: users.filter(TABS[tab]).length })}</span>
          </div>

          {visible.length === 0 ? (
            <p className="m-0 border-t border-divider p-6 text-center text-muted">{t.empty}</p>
          ) : (
            <table className="gn-table">
              <thead>
                <tr>
                  <th>{t.cols.user}</th>
                  <th>{t.cols.org}</th>
                  <th>{t.cols.role}</th>
                  {!live && <th className="max-xl:hidden">{t.cols.login}</th>}
                  <th className="max-xl:hidden">{t.cols.seen}</th>
                  <th>{t.cols.status}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((u) => (
                  <tr
                    key={u.id}
                    aria-selected={u.id === selectedId}
                    tabIndex={0}
                    onClick={() => setSelectedId(u.id)}
                    onKeyDown={(e) => e.key === "Enter" && setSelectedId(u.id)}
                  >
                    <td>
                      <b>{u.name}</b>
                      <br />
                      <span className="text-muted">{u.email}</span>
                    </td>
                    <td>{u.orgs.length ? u.orgs.map(([id]) => orgs[id]).join(", ") : t.card.none}</td>
                    <td>{roleOf(u) ? <span className="gn-tag whitespace-nowrap">{t.roles[roleOf(u)]}</span> : t.card.none}</td>
                    {!live && <td className="max-xl:hidden">{t.loginMethods[u.login]}</td>}
                    <td className="whitespace-nowrap text-muted max-xl:hidden">{u.seenLabel}</td>
                    <td>
                      <StatusTag tone={STATUS_TONE[u.status]}>{t.statuses[u.status]}</StatusTag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <aside className="gn-panel sticky top-16 flex w-[300px] flex-none flex-col gap-2 p-3">
          {!selected ? (
            <p className="m-0 text-muted">{t.card.select}</p>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <span className="flex size-11 flex-none items-center justify-center rounded-full bg-border text-[17px] font-semibold" aria-hidden="true">
                  {initials(selected.name)}
                </span>
                <div className="min-w-0">
                  <b className="block truncate">{selected.name}</b>
                  <span className="text-muted">{selected.id}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                <StatusTag tone={STATUS_TONE[selected.status]}>{t.statuses[selected.status]}</StatusTag>
                {roleOf(selected) && <span className="gn-tag">{t.roles[roleOf(selected)]}</span>}
              </div>
              <ul className="m-0 list-none p-0 text-muted">
                <li className="border-t border-divider py-[7px] break-all">
                  {t.card.email}: {selected.email}
                </li>
                <li className="border-t border-divider py-[7px]">
                  {t.card.phone}: {selected.phone || t.card.none}
                </li>
                <li className="border-t border-divider py-[7px]">
                  {t.card.orgs}: {selected.orgs.length ? selected.orgs.map(([id]) => orgs[id]).join(", ") : t.card.none}
                </li>
                <li className="border-t border-divider py-[7px]">
                  {t.card.registered}: {new Date(selected.created).toLocaleDateString(lang)} · {selected.seenLabel}
                </li>
              </ul>
              {selected.blockedReason && (
                <p className="m-0 break-words text-danger">
                  {tl.blockedReason}: {selected.blockedReason}
                </p>
              )}
              <div className="flex gap-3">
                {["records", "projects", live ? "sessions" : "tickets"].map((k) => (
                  <div key={k} className="flex-1">
                    <span className="text-muted">{k === "sessions" ? tl.sessions : t.card[k]}</span>
                    <br />
                    <b>{n.format(selected[k])}</b>
                  </div>
                ))}
              </div>
              {live ? (
                <UserActions u={selected} t={t} tl={tl} onAction={onAction} />
              ) : (
                <>
                  <button type="button" className="gn-btn" onClick={() => say(t.card.resetSent)}>
                    {t.card.resetPassword}
                  </button>
                  <button type="button" className="gn-btn" onClick={() => say(t.card.sessionsEnded)}>
                    {t.card.endSessions}
                  </button>
                  {selected.system !== "developer" &&
                    (selected.status === "blocked" ? (
                      <button type="button" className="gn-btn" onClick={() => update(selected.id, { status: "active" })}>
                        {t.card.unblock}
                      </button>
                    ) : (
                      <button type="button" className="gn-btn !border-danger !text-danger" onClick={() => update(selected.id, { status: "blocked" })}>
                        {t.card.block}
                      </button>
                    ))}
                  <p className="m-0 min-h-5 text-[12px] text-accent" role="status">
                    {notice}
                  </p>
                </>
              )}
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
