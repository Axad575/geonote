"use client";

import { useState } from "react";
import { FilePicker, MessageFiles, ticketError } from "@/components/tickets/TicketFiles";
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
// onReply(id, text, files) и onPatch(id, { status?, priority? }) возвращают промис.
// t — dict.dev.tickets, tt — dict.tickets
export function DevTicketsView({ t, tt, tickets, onReply, onPatch }) {
  const [tab, setTab] = useState("open");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState(tickets.find((x) => x.status === "open")?.id ?? tickets[0]?.id);

  const q = query.trim().toLowerCase();
  const visible = tickets
    .filter((x) => TABS[tab](x.status))
    .filter((x) => !category || x.category === category)
    .filter((x) => !q || `#${x.id} ${x.subject} ${x.userName} ${x.userEmail}`.toLowerCase().includes(q));
  const sel = tickets.find((x) => x.id === selectedId);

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
            <TicketCard key={sel.id} sel={sel} t={t} tt={tt} onReply={onReply} onPatch={onPatch} />
          )}
        </section>
      </div>
    </main>
  );
}

function TicketCard({ sel, t, tt, onReply, onPatch }) {
  const [reply, setReply] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(ticketError(tt, e));
    }
    setBusy(false);
  }
  const patch = (p) => run(() => onPatch(sel.id, p));

  function send(e) {
    e.preventDefault();
    const text = reply.trim();
    if (!text || busy) return;
    run(async () => {
      await onReply(sel.id, text, files);
      setReply("");
      setFiles([]);
    });
  }

  return (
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
          onChange={(status) => patch({ status })}
          options={STATUSES.map((value) => ({ value, label: `${t.status}: ${t.statuses[value]}` }))}
        />
        <FilterSelect
          label={t.priority}
          value={sel.priority}
          onChange={(priority) => patch({ priority })}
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
              {m.from === "support" ? m.author ?? tt.support : sel.userName} · {m.atLabel}
            </span>
            <span className="block break-words whitespace-pre-line">{m.text}</span>
            <MessageFiles t={tt} files={m.files} />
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
        <FilePicker t={tt} files={files} onChange={setFiles} />
        {error && (
          <p role="alert" className="m-0 text-danger">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          {sel.status === "closed" ? (
            <button type="button" className="gn-btn" disabled={busy} onClick={() => patch({ status: "open" })}>
              {tt.reopen}
            </button>
          ) : (
            <button type="button" className="gn-btn" disabled={busy} onClick={() => patch({ status: "closed" })}>
              {tt.close}
            </button>
          )}
          <span className="flex-1" />
          <button type="submit" className="gn-btn gn-btn-primary" disabled={!reply.trim() || busy}>
            {busy ? tt.sending : tt.send}
          </button>
        </div>
      </form>
    </div>
  );
}

// Демо-режим: изменения живут в памяти страницы
export function DevTicketsDemo({ t, tt, tickets: initial }) {
  const [tickets, setTickets] = useState(initial);
  const update = (id, patch) => setTickets((list) => list.map((x) => (x.id === id ? { ...x, updatedLabel: tt.justNow, ...patch(x) } : x)));
  return (
    <DevTicketsView
      t={t}
      tt={tt}
      tickets={tickets}
      onReply={async (id, text, files) =>
        update(id, (x) => ({
          messages: [...x.messages, { from: "support", text, atLabel: tt.justNow, files: files.map((f) => ({ name: f.name })) }],
          // Ответили — ждём пользователя
          status: x.status === "closed" ? "closed" : "waiting",
        }))
      }
      onPatch={async (id, p) => update(id, () => p)}
    />
  );
}
