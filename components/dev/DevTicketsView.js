"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { StatusTag } from "./Status";

const TABS = {
  open: (s) => s === "open",
  in_progress: (s) => s === "in_progress",
  waiting: (s) => s === "waiting",
  closed: (s) => s === "closed",
  all: () => true,
};
const STATUSES = ["open", "in_progress", "waiting", "closed"];
const PRIORITIES = ["low", "normal", "high"];
const STATUS_TONE = { open: "bad", in_progress: "warn", waiting: "muted", closed: "ok" };

// Тикеты всех пользователей со стороны поддержки.
// tickets — subject/text на нужном языке, подписи времени готовы; userName, userEmail, orgName — автор.
// t — dict.dev.tickets, tt — dict.tickets
export function DevTicketsView({ t, tt, tickets: initial }) {
  const [tickets, setTickets] = useState(initial);
  const [tab, setTab] = useState("open");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState(initial.find((x) => x.status === "open")?.id ?? initial[0]?.id);
  const [reply, setReply] = useState("");

  const q = query.trim().toLowerCase();
  const visible = tickets
    .filter((x) => TABS[tab](x.status))
    .filter((x) => !category || x.category === category)
    .filter((x) => !q || `#${x.id} ${x.subject} ${x.userName} ${x.userEmail}`.toLowerCase().includes(q));
  const sel = tickets.find((x) => x.id === selectedId);

  const update = (id, patch) => setTickets((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  function send(e) {
    e.preventDefault();
    const text = reply.trim();
    if (!text || !sel) return;
    update(sel.id, {
      messages: [...sel.messages, { from: "support", text, atLabel: tt.justNow }],
      updatedLabel: tt.justNow,
      // Ответили — ждём пользователя
      status: sel.status === "closed" ? "closed" : "waiting",
    });
    setReply("");
  }

  return (
    <main className="flex flex-col gap-3 p-4">
      <div>
        <PageHeader title={t.title} meta={fill(t.meta, { n: tickets.filter((x) => x.status !== "closed").length })} />
        <Tabs
          items={Object.keys(TABS).map((id) => ({ id, label: t.tabs[id], count: tickets.filter((x) => TABS[id](x.status)).length }))}
          value={tab}
          onChange={setTab}
          label={t.title}
        />
      </div>

      <div className="flex items-start gap-3">
        <section className="gn-panel w-[300px] flex-none xl:w-[380px]">
          <div className="flex flex-col gap-2 p-3">
            <SearchInput label={t.search} value={query} onChange={setQuery} />
            <FilterSelect
              label={tt.category}
              value={category}
              onChange={setCategory}
              options={[{ value: "", label: tt.allCategories }, ...Object.entries(tt.categories).map(([value, label]) => ({ value, label }))]}
            />
          </div>
          {visible.length === 0 ? (
            <p className="m-0 border-t border-divider p-6 text-center text-muted">{tt.empty}</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {visible.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    aria-current={x.id === selectedId || undefined}
                    onClick={() => setSelectedId(x.id)}
                    className={`block w-full cursor-pointer border-0 border-t border-divider bg-transparent px-3 py-2.5 text-left font-[inherit] text-text hover:bg-bg ${
                      x.id === selectedId ? "!bg-accent-soft" : ""
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <b className="min-w-0 flex-1 truncate">{x.subject}</b>
                      {x.priority === "high" && <StatusTag tone="bad">{tt.priorities.high}</StatusTag>}
                    </span>
                    <span className="block truncate text-muted">
                      #{x.id} · {x.userName} · {x.orgName}
                    </span>
                    <span className="mt-0.5 flex items-center gap-2 text-muted">
                      <StatusTag tone={STATUS_TONE[x.status]}>{t.statuses[x.status]}</StatusTag>
                      <span className="text-[12px]">{tt.categories[x.category]}</span>
                      <span className="ml-auto text-[12px]">{x.updatedLabel}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="gn-panel min-w-0 flex-1 p-3">
          {!sel ? (
            <p className="m-0 text-muted">{tt.noSelection}</p>
          ) : (
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="m-0 text-base font-semibold">
                  <span className="text-muted">#{sel.id}</span> {sel.subject}
                </h2>
                <p className="m-0 text-muted">
                  {sel.userName} · {sel.userEmail} · {sel.orgName}
                  {sel.record && <> · {fill(tt.linkedRecord, { id: sel.record })}</>}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <FilterSelect
                  label={t.status}
                  value={sel.status}
                  onChange={(status) => update(sel.id, { status })}
                  options={STATUSES.map((value) => ({ value, label: `${t.status}: ${t.statuses[value]}` }))}
                />
                <FilterSelect
                  label={t.priority}
                  value={sel.priority}
                  onChange={(priority) => update(sel.id, { priority })}
                  options={PRIORITIES.map((value) => ({ value, label: `${t.priority}: ${tt.priorities[value]}` }))}
                />
                <span className="gn-tag">{tt.categories[sel.category]}</span>
              </div>

              <ol className="m-0 flex list-none flex-col gap-2 p-0">
                {sel.messages.map((m, i) => (
                  <li
                    key={i}
                    className={`max-w-[80%] rounded-[8px] border border-border px-3 py-2 ${
                      m.from === "support" ? "self-end bg-accent-soft" : "self-start bg-bg"
                    }`}
                  >
                    <span className="block text-[12px] text-muted">
                      {m.from === "support" ? tt.support : sel.userName} · {m.atLabel}
                    </span>
                    {m.text}
                  </li>
                ))}
              </ol>

              <form className="flex flex-col gap-2" onSubmit={send}>
                <textarea
                  className="gn-input min-h-[80px] resize-y"
                  aria-label={t.replyPlaceholder}
                  placeholder={t.replyPlaceholder}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                />
                <div className="flex gap-2">
                  {sel.status === "closed" ? (
                    <button type="button" className="gn-btn" onClick={() => update(sel.id, { status: "open" })}>
                      {tt.reopen}
                    </button>
                  ) : (
                    <button type="button" className="gn-btn" onClick={() => update(sel.id, { status: "closed" })}>
                      {tt.close}
                    </button>
                  )}
                  <span className="flex-1" />
                  <button type="submit" className="gn-btn gn-btn-primary" disabled={!reply.trim()}>
                    {tt.send}
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
