"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { RowMenu } from "./RowMenu";
import { StatusTag } from "./Status";

const TABS = ["all", "active", "trial", "suspended", "deleted"];
const STATUS_TONE = { active: "ok", trial: "warn", suspended: "bad", deleted: "muted" };

// orgs — организации; owners — { id: { name, email } }; t — dict.dev.orgs.
// С onAction (режим сервера) — onAction("suspend" | "resume", организация). Подписок, корзины
// и списка регионов на сервере пока нет — эти столбцы, действия и фильтры скрыты.
export function OrgsView({ lang, t, orgs: initial, owners, onAction }) {
  const live = Boolean(onAction);
  const [demoOrgs, setOrgs] = useState(initial);
  const orgs = live ? initial : demoOrgs;
  const tabs = live ? ["all", "active", "suspended"] : TABS;
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [plan, setPlan] = useState("");
  const [region, setRegion] = useState("");

  const n = new Intl.NumberFormat(lang);
  const date = (iso) => (iso ? new Date(iso).toLocaleDateString(lang) : "—");
  const nameOf = (o) => o.name ?? t.personal;

  const count = (id) => (id === "all" ? orgs.filter((o) => o.status !== "deleted") : orgs.filter((o) => o.status === id)).length;
  const q = query.trim().toLowerCase();
  const visible = orgs
    .filter((o) => (tab === "all" ? o.status !== "deleted" : o.status === tab))
    .filter((o) => !plan || o.plan === plan)
    .filter((o) => !region || o.region === region)
    .filter((o) => !q || `${nameOf(o)} ${o.id} ${owners[o.owner]?.name} ${owners[o.owner]?.email}`.toLowerCase().includes(q));

  const setStatus = (id, status) => setOrgs((list) => list.map((o) => (o.id === id ? { ...o, status } : o)));

  const actions = (o) => {
    if (live) {
      const kind = o.status === "suspended" ? "resume" : "suspend";
      return [{ label: t.menu[kind], danger: kind === "suspend", onClick: () => onAction(kind, o) }];
    }
    if (o.status === "deleted") return [{ label: t.menu.restore, onClick: () => setStatus(o.id, "active") }];
    return [
      o.status === "suspended"
        ? { label: t.menu.resume, onClick: () => setStatus(o.id, "active") }
        : { label: t.menu.suspend, onClick: () => setStatus(o.id, "suspended") },
      { label: t.menu.remove, danger: true, onClick: () => setStatus(o.id, "deleted") },
    ];
  };

  return (
    <main className="flex flex-col gap-3 p-4">
      <div>
        <PageHeader
          title={t.title}
          meta={n.format(orgs.filter((o) => o.status !== "deleted").length)}
          actions={
            <>
              <button type="button" className="gn-btn" disabled>
                {t.export}
              </button>
              <button type="button" className="gn-btn gn-btn-primary" disabled>
                {t.create}
              </button>
            </>
          }
        />
        <Tabs items={tabs.map((id) => ({ id, label: t.tabs[id], count: count(id) }))} value={tab} onChange={setTab} label={t.title} />
      </div>

      <section className="gn-panel">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <SearchInput label={t.search} value={query} onChange={setQuery} className="w-[260px]" />
          {!live && (
            <>
              <FilterSelect
                label={t.cols.plan}
                value={plan}
                onChange={setPlan}
                options={[{ value: "", label: t.anyPlan }, ...Object.entries(t.plans).map(([value, label]) => ({ value, label }))]}
              />
              <FilterSelect
                label={t.anyRegion}
                value={region}
                onChange={setRegion}
                options={[{ value: "", label: t.anyRegion }, ...Object.entries(t.regions).map(([value, label]) => ({ value, label }))]}
              />
            </>
          )}
          <span className="ml-auto text-muted">{fill(t.shown, { n: visible.length, total: count(tab) })}</span>
        </div>

        {visible.length === 0 ? (
          <p className="m-0 border-t border-divider p-6 text-center text-muted">{t.empty}</p>
        ) : (
          <table className="gn-table">
            <thead>
              <tr>
                <th>{t.cols.org}</th>
                <th>{t.cols.owner}</th>
                {!live && <th>{t.cols.plan}</th>}
                <th className="text-right max-xl:hidden">{t.cols.members}</th>
                <th className="text-right max-xl:hidden">{t.cols.projects}</th>
                <th className="text-right max-xl:hidden">{t.cols.records}</th>
                <th className="text-right">{t.cols.storage}</th>
                {!live && <th>{t.cols.until}</th>}
                <th>{t.cols.status}</th>
                <th>
                  <span className="sr-only">{t.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((o) => (
                <tr key={o.id} className="!cursor-default">
                  <td>
                    <b>{nameOf(o)}</b>
                    <br />
                    <span className="text-muted">
                      {[o.id, live ? o.region : t.regions[o.region]].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td>
                    {owners[o.owner]?.name}
                    <br />
                    <span className="text-muted">{owners[o.owner]?.email}</span>
                  </td>
                  {!live && (
                    <td>
                      <span className="gn-tag">{t.plans[o.plan]}</span>
                    </td>
                  )}
                  <td className="text-right tabular-nums max-xl:hidden">{n.format(o.members)}</td>
                  <td className="text-right tabular-nums max-xl:hidden">{n.format(o.projects)}</td>
                  <td className="text-right tabular-nums max-xl:hidden">{n.format(o.records)}</td>
                  <td className="text-right tabular-nums whitespace-nowrap">{o.sizeLabel ?? t.gb.replace("{n}", n.format(o.storageGb))}</td>
                  {!live && <td className="whitespace-nowrap">{date(o.until)}</td>}
                  <td>
                    <StatusTag tone={STATUS_TONE[o.status]}>{t.statuses[o.status]}</StatusTag>
                    {o.reason && <span className="block text-muted">{o.reason}</span>}
                  </td>
                  <td className="w-12">
                    <RowMenu label={t.actions} items={actions(o)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
