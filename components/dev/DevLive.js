"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { FilterSelect, SearchInput } from "@/components/ui/controls";
import { PageHeader, Panel, Row } from "@/components/ui/Panel";
import { startImpersonation } from "@/lib/auth-actions";
import { adminPost, agoText, bytesText, durationText, useAdmin, within } from "@/lib/dev-api";
import { fill } from "@/lib/i18n/fill";
import { progressOf, taskCounts } from "@/lib/projects";
import { localText, rockText, shortDate } from "@/lib/records";
import { ActionDialog } from "./ActionDialog";
import { Bars, RangeBars } from "./Bars";
import { DevProjectsView } from "./DevProjectsView";
import { DevProjectView } from "./DevProjectView";
import { OrgsView } from "./OrgsView";
import { Stat } from "./Stat";
import { StatusTag } from "./Status";
import { UsersView } from "./UsersView";

// Страницы консоли в режиме сервера: берут данные из /admin/* и отдают их тем же
// таблицам, что и демо-режим. tl — dict.dev.live.

// Пока данных нет — загрузка или ошибка с кнопкой «Повторить»
export function Pending({ tl, error, reload }) {
  return (
    <main className="p-4">
      {error ? (
        <div className="gn-panel flex items-center gap-3 p-4" role="alert">
          <span className="flex-1">{tl.failed}</span>
          <button type="button" className="gn-btn" onClick={reload}>
            {tl.retry}
          </button>
        </div>
      ) : (
        <p className="m-0 text-muted">{tl.loading}</p>
      )}
    </main>
  );
}

const dayLabel = (day) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
const LOW_DISK = 0.1;

// ---------- Обзор ----------

export function DevOverviewLive({ lang, t, tl }) {
  const { data, error, reload } = useAdmin("/overview");
  if (!data) return <Pending tl={tl} error={error} reload={reload} />;
  const c = data.counts;
  const n = new Intl.NumberFormat(lang);
  const size = (b) => bytesText(b, lang, tl.units);
  const lowDisk = data.disk && data.disk.free < data.disk.total * LOW_DISK;
  const attention = [
    lowDisk && ["disk", size(data.disk.free), "/system"],
    c.usersBlocked > 0 && ["usersBlocked", n.format(c.usersBlocked), "/users"],
    c.orgsSuspended > 0 && ["orgsSuspended", n.format(c.orgsSuspended), "/organizations"],
    c.ticketsOpen > 0 && ["ticketsOpen", n.format(c.ticketsOpen), "/tickets"],
    c.suggestions > 0 && ["suggestions", n.format(c.suggestions), "/library"],
  ].filter(Boolean);

  return (
    <main className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap gap-3">
        <Stat label={t.orgs} value={n.format(c.organizations)} note={fill(t.new30, { n: n.format(c.orgsNew30) })} />
        <Stat label={t.users} value={n.format(c.users)} note={fill(t.active7, { n: n.format(c.usersActive7) })} />
        <Stat label={t.records} value={n.format(c.records)} note={fill(t.last7, { n: n.format(c.recordsLast7) })} />
        <Stat label={t.storage} value={size(c.fileBytes)} note={data.disk ? fill(t.ofTotal, { n: size(data.disk.total) }) : ""} />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-[320px] flex-[2] flex-col gap-3">
          <RangeBars title={t.newUsers} series={data.newUsers.map((x) => x.n)} labels={data.newUsers.map((x) => dayLabel(x.day))} rangeLabel={t.days} label={t.newUsers} />
          <Panel title={t.recordsPerDay}>
            <Bars values={data.records.map((x) => x.n)} labels={data.records.map((x) => dayLabel(x.day))} label={t.recordsPerDay} />
          </Panel>
        </div>
        <Panel title={t.attention} className="min-w-[260px] flex-1">
          {attention.length === 0 ? (
            <p className="m-0 text-muted">{tl.allGood}</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {attention.map(([key, value, path]) => (
                <li key={key} className="border-t border-divider py-[7px]">
                  <Link href={`/${lang}/dev${path}`}>{fill(tl.attention[key], { n: value })}</Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </main>
  );
}

// ---------- Пользователи ----------

const USER_ACTIONS = {
  block: { path: "block", needReason: true, danger: true },
  unblock: { path: "unblock" },
  endSessions: { path: "end-sessions" },
  grant: { path: "role", needReason: true, body: { role: "developer" } },
  revoke: { path: "role", needReason: true, danger: true, body: { role: "user" } },
  impersonate: { needReason: true },
};
const WEEK = 7 * 864e5;

export function DevUsersLive({ lang, t, tl }) {
  const { data, error, reload } = useAdmin("/users");
  const [action, setAction] = useState(null); // { kind, user }

  const { users, orgs } = useMemo(() => {
    const orgs = {};
    const users = (data?.users ?? []).map((u) => {
      for (const o of u.orgs) orgs[o.id] = localText(o.name, lang) || o.id;
      return {
        ...u,
        name: u.name || u.email,
        phone: u.phone ?? "",
        system: u.role,
        me: u.email === data.me,
        orgs: u.orgs.map((o) => [o.id, o.role]),
        seenLabel: u.seenAt ? agoText(u.seenAt, lang) : tl.never,
        active7: within(u.seenAt, WEEK),
        status: u.blockedAt ? "blocked" : "active",
        created: u.createdAt,
      };
    });
    return { users, orgs };
  }, [data, lang, tl]);

  if (!data) return <Pending tl={tl} error={error} reload={reload} />;

  const submit = async (reason) => {
    const { kind, user } = action;
    if (kind === "impersonate") {
      const res = await startImpersonation(user.id, reason, lang);
      if (res.error) throw Object.assign(new Error(res.error), { code: res.error });
      // Полная перезагрузка намеренно: в памяти вкладки данные разработчика
      location.assign(res.home);
      return;
    }
    const a = USER_ACTIONS[kind];
    await adminPost(`/users/${user.id}/${a.path}`, { ...a.body, reason });
    await reload();
    setAction(null);
  };

  return (
    <>
      <UsersView lang={lang} t={t} tl={tl} users={users} orgs={orgs} onAction={(kind, user) => setAction({ kind, user })} />
      {action && (
        <ActionDialog
          tl={tl}
          kind={action.kind}
          name={action.user.name}
          needReason={USER_ACTIONS[action.kind].needReason}
          danger={USER_ACTIONS[action.kind].danger}
          onSubmit={submit}
          onClose={() => setAction(null)}
        />
      )}
    </>
  );
}

// ---------- Организации ----------

export function DevOrgsLive({ lang, t, tl }) {
  const { data, error, reload } = useAdmin("/organizations");
  const [action, setAction] = useState(null); // { kind: "suspend" | "resume", org }
  if (!data) return <Pending tl={tl} error={error} reload={reload} />;

  const orgs = data.organizations.map((o) => ({
    ...o,
    name: localText(o.name, lang) || o.id,
    region: localText(o.region, lang),
    owner: o.ownerEmail,
    status: o.suspendedAt ? "suspended" : "active",
    reason: o.suspendedReason,
    sizeLabel: bytesText(o.bytes, lang, tl.units),
  }));
  const owners = Object.fromEntries(data.organizations.map((o) => [o.ownerEmail, { name: o.ownerName || o.ownerEmail, email: o.ownerEmail }]));

  const submit = async (reason) => {
    await adminPost(`/organizations/${encodeURIComponent(action.org.id)}/${action.kind}`, { reason });
    await reload();
    setAction(null);
  };

  return (
    <>
      <OrgsView lang={lang} t={t} orgs={orgs} owners={owners} onAction={(kind, org) => setAction({ kind, org })} />
      {action && (
        <ActionDialog
          tl={tl}
          kind={action.kind}
          name={action.org.name}
          needReason={action.kind === "suspend"}
          danger={action.kind === "suspend"}
          onSubmit={submit}
          onClose={() => setAction(null)}
        />
      )}
    </>
  );
}

// ---------- Проекты ----------

const today = () => new Date().toISOString().slice(0, 10);
const orgNameOf = (org, lang, personal) => (org.kind === "personal" ? `${personal} · ${org.owner}` : localText(org.name, lang) || org.id);

// Поля проекта, общие для списка и карточки. people — { email: имя }
function projectBase(p, { lang, personal, people }) {
  const members = (p.members ?? []).map((m) => ({ ...m, name: people[m.id] || String(m.id), email: String(m.id) }));
  const tasks = taskCounts(p.taskList ?? [], today());
  return {
    id: p.id,
    name: localText(p.name, lang) || p.id,
    category: p.category,
    status: p.status ?? "active", // у созданных на телефоне статуса может не быть
    org: p.org.id,
    orgName: orgNameOf(p.org, lang, personal),
    members,
    lead: members.find((m) => m.role === "lead")?.name ?? "—",
    tasks,
    progress: progressOf({ tasks }),
    updatedLabel: agoText(p.updatedAt, lang),
  };
}

export function DevProjectsLive({ lang, t, tp, tl, personal }) {
  const { data, error, reload } = useAdmin("/projects");
  if (!data) return <Pending tl={tl} error={error} reload={reload} />;
  const rows = data.projects.map((p) => {
    const b = projectBase(p, { lang, personal, people: data.people });
    return { ...b, members: b.members.length, records: p.recordCount };
  });
  return <DevProjectsView lang={lang} t={t} tp={tp} projects={rows} orgs={Object.fromEntries(rows.map((r) => [r.org, r.orgName]))} />;
}

export function DevProjectLive({ id, lang, dict }) {
  const tl = dict.dev.live;
  const { data, error, reload } = useAdmin(`/projects/${encodeURIComponent(id)}`);
  if (!data) return <Pending tl={tl} error={error} reload={reload} />;
  const { project: p, people } = data;
  const nameOf = (email) => (email ? people[email] || String(email) : "—");
  const base = projectBase(p, { lang, personal: dict.dev.orgs.personal, people });
  const records = data.records.map((r) => ({
    id: r.id,
    type: r.type ?? "outcrop",
    coords: r.coords ?? null,
    measurements: r.measurements ?? [],
    samples: r.samples?.length ?? 0,
    photos: r.photos?.length ?? 0,
    draft: Boolean(r.draft),
    dateLabel: r.date ? shortDate(r.date) : "—",
    rock: rockText(r, dict.records, lang),
    place: localText(r.place, lang),
    author: nameOf(r.author),
  }));
  const sum = (key) => records.reduce((s, r) => s + (Array.isArray(r[key]) ? r[key].length : r[key]), 0);
  const view = {
    ...base,
    description: localText(p.description, lang),
    priority: p.priority,
    start: p.start,
    end: p.end,
    budget: p.budget,
    area: p.area ?? null,
    stats: { stations: records.length, measures: sum("measurements"), samples: sum("samples") },
    taskList: (p.taskList ?? []).map((x) => ({
      id: x.id,
      title: localText(x.title, lang),
      assignee: nameOf(x.assignee),
      due: x.due,
      status: x.status,
      overdue: x.status !== "done" && Boolean(x.due) && x.due < today(),
    })),
    files: (p.files ?? []).map((f) => ({ id: f.id, name: f.name, kind: f.kind, sizeLabel: bytesText((f.sizeKb ?? 0) * 1024, lang, tl.units), author: nameOf(f.author), at: f.at })),
    records,
    layers: data.layers,
  };
  return <DevProjectView lang={lang} p={view} t={dict.dev.projects} tp={dict.projects} tpr={dict.project} td={dict.dev.projects} types={dict.home.recordTypesShort} tmap={dict.map} />;
}

// ---------- Система ----------

function Service({ title, tone, label, metrics }) {
  return (
    <section className="gn-panel p-3">
      <div className="mb-1 flex items-center gap-2">
        <h2 className="m-0 flex-1 text-[13px] font-semibold">{title}</h2>
        <StatusTag tone={tone}>{label}</StatusTag>
      </div>
      {metrics.map(([name, value]) => (
        <p key={name} className="m-0 text-muted">
          {name}: <span className="text-text tabular-nums">{value}</span>
        </p>
      ))}
    </section>
  );
}

export function DevSystemLive({ lang, t, tl, status }) {
  const { data, error, reload } = useAdmin("/system");
  if (!data) return <Pending tl={tl} error={error} reload={reload} />;
  const s = tl.system;
  const n = new Intl.NumberFormat(lang);
  const size = (b) => bytesText(b, lang, tl.units);
  const used = (total, free) => fill(s.of, { used: size(total - free), total: size(total) });
  const time = (iso) => new Date(iso).toLocaleString(lang, { dateStyle: "short", timeStyle: "medium" });
  const { api, host, db, sync } = data;
  const lowDisk = host.disk && host.disk.free < host.disk.total * LOW_DISK;

  return (
    <main className="flex flex-col gap-3 p-4">
      <PageHeader
        title={t.title}
        meta={fill(t.updated, { time: time(data.now) })}
        actions={
          <button type="button" className="gn-btn" onClick={reload}>
            {t.refresh}
          </button>
        }
      />
      {error && (
        <p className="m-0 text-danger" role="alert">
          {tl.failed}
        </p>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        <Service title={s.api} tone="ok" label={status.ok} metrics={[[s.uptime, durationText(api.uptimeSec, lang)], [s.memory, size(api.memory)], [s.version, `Node ${api.node}`]]} />
        <Service
          title={s.database}
          tone="ok"
          label={status.ok}
          metrics={[
            [s.ping, `${n.format(Math.max(0.1, Math.round(db.pingMs * 10) / 10))} ms`],
            [s.size, size(db.bytes)],
            [s.connections, `${db.connections} / ${db.maxConnections}`],
            [s.version, `PostgreSQL ${db.version}`],
            [s.migration, db.migration?.name ?? "—"],
          ]}
        />
        <Service
          title={s.server}
          tone={lowDisk ? "warn" : "ok"}
          label={lowDisk ? fill(tl.attention.disk, { n: size(host.disk.free) }) : status.ok}
          metrics={[[s.uptime, durationText(host.uptimeSec, lang)], [s.memory, used(host.memoryTotal, host.memoryFree)], [s.disk, host.disk ? used(host.disk.total, host.disk.free) : "—"]]}
        />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <Panel title={s.sync} className="min-w-[260px] flex-1">
          <ul className="m-0 list-none p-0">
            <Row aside={n.format(sync.changes24)}>{s.changes}</Row>
            <Row aside={n.format(sync.clients24)}>{s.clients}</Row>
            <Row aside={sync.lastAt ? agoText(sync.lastAt, lang) : "—"}>{s.last}</Row>
            <Row aside={n.format(data.sessions)}>{s.sessions}</Row>
          </ul>
        </Panel>
        <Panel title={s.errors} className="min-w-[320px] flex-[1.6]">
          {data.errors.length === 0 ? (
            <p className="m-0 text-muted">{s.noErrors}</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {data.errors.map((e, i) => (
                <li key={`${e.at}-${i}`} className="border-t border-divider py-[7px] break-words">
                  <span className="text-muted tabular-nums">{time(e.at)}</span> · {e.method} {e.route}
                  <span className="block text-danger">{e.message}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </main>
  );
}

// ---------- Журнал аудита ----------

const AUDIT_TONE = { "library.remove": "bad", "library.reject": "bad", "user.block": "bad", "org.suspend": "bad", "user.impersonate": "warn", "user.grant_developer": "warn", "user.revoke_developer": "warn" };

export function DevAuditLive({ lang, tl }) {
  const ta = tl.audit;
  const { data, error, reload } = useAdmin("/audit");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  if (!data) return <Pending tl={tl} error={error} reload={reload} />;
  const q = query.trim().toLowerCase();
  const rows = data.entries
    .filter((e) => !kind || e.action === kind)
    .filter((e) => !q || `${e.actor} ${e.label} ${e.entityId} ${e.reason}`.toLowerCase().includes(q));

  return (
    <main className="flex flex-col gap-3 p-4">
      <PageHeader title={ta.title} meta={data.entries.length} />
      <section className="gn-panel overflow-x-auto">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <SearchInput label={ta.search} value={query} onChange={setQuery} className="w-[260px]" />
          <FilterSelect
            label={ta.anyAction}
            value={kind}
            onChange={setKind}
            options={[{ value: "", label: ta.anyAction }, ...Object.entries(ta.actions).map(([value, label]) => ({ value, label }))]}
          />
        </div>
        {rows.length === 0 ? (
          <p className="m-0 border-t border-divider p-6 text-center text-muted">{ta.empty}</p>
        ) : (
          <table className="gn-table">
            <thead>
              <tr>
                {Object.entries(ta.cols).map(([k, label]) => (
                  <th key={k}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="!cursor-default">
                  <td className="whitespace-nowrap text-muted">{new Date(e.at).toLocaleString(lang, { dateStyle: "short", timeStyle: "short" })}</td>
                  <td>{e.actor}</td>
                  <td>
                    <StatusTag tone={AUDIT_TONE[e.action]}>{ta.actions[e.action] ?? e.action}</StatusTag>
                  </td>
                  <td>{e.label || e.entityId}</td>
                  <td className="break-words">{e.reason || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
