"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader, ProgressBar } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { StatusTag } from "./Status";

const TABS = ["all", "active", "upcoming", "done", "archived"];
const STATUS_TONE = { active: "ok", upcoming: "warn", done: "muted", archived: "muted" };

// projects — уже подготовлены на сервере: name, orgName, lead, records, progress, updatedLabel
// t — dict.dev.projects, tp — dict.projects
export function DevProjectsView({ lang, t, tp, projects, orgs }) {
  const router = useRouter();
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [org, setOrg] = useState("");

  const q = query.trim().toLowerCase();
  const inTab = (id) => projects.filter((p) => id === "all" || p.status === id);
  const visible = inTab(tab)
    .filter((p) => !org || p.org === org)
    .filter((p) => !q || `${p.name} ${p.id} ${p.orgName} ${p.lead}`.toLowerCase().includes(q));
  const open = (id) => router.push(`/${lang}/dev/projects/${id}`);

  return (
    <main className="flex flex-col gap-3 p-4">
      <div>
        <PageHeader title={t.title} meta={projects.length} />
        <Tabs items={TABS.map((id) => ({ id, label: tp.tabs[id], count: inTab(id).length }))} value={tab} onChange={setTab} label={t.title} />
      </div>

      <section className="gn-panel">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <SearchInput label={t.search} value={query} onChange={setQuery} className="w-[260px]" />
          <FilterSelect
            label={t.anyOrg}
            value={org}
            onChange={setOrg}
            options={[{ value: "", label: t.anyOrg }, ...Object.entries(orgs).map(([value, label]) => ({ value, label }))]}
          />
          <span className="ml-auto text-muted">{fill(t.shown, { n: visible.length, total: inTab(tab).length })}</span>
        </div>

        {visible.length === 0 ? (
          <p className="m-0 border-t border-divider p-6 text-center text-muted">{t.empty}</p>
        ) : (
          <table className="gn-table">
            <thead>
              <tr>
                <th>{t.cols.project}</th>
                <th>{t.cols.org}</th>
                <th className="max-xl:hidden">{t.cols.lead}</th>
                <th>{t.cols.status}</th>
                <th className="text-right">{t.cols.records}</th>
                <th className="text-right max-xl:hidden">{t.cols.members}</th>
                <th className="w-[140px]">{t.cols.tasks}</th>
                <th className="max-xl:hidden">{t.cols.updated}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.id} tabIndex={0} onClick={() => open(p.id)} onKeyDown={(e) => e.key === "Enter" && open(p.id)}>
                  <td>
                    <b>{p.name}</b>
                    <br />
                    <span className="text-muted">
                      {[p.id, tp.categories[p.category]].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td>{p.orgName}</td>
                  <td className="max-xl:hidden">{p.lead}</td>
                  <td>
                    <StatusTag tone={STATUS_TONE[p.status]}>{tp.statuses[p.status]}</StatusTag>
                  </td>
                  <td className="text-right tabular-nums">{p.records}</td>
                  <td className="text-right tabular-nums max-xl:hidden">{p.members}</td>
                  <td>
                    <span className="text-muted">{fill(tp.tasks, p.tasks)}</span>
                    <ProgressBar value={p.progress} />
                  </td>
                  <td className="whitespace-nowrap text-muted max-xl:hidden">{p.updatedLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
