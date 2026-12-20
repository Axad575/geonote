"use client";

import { useEffect, useState } from "react";
import { PageHeader, Tag } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { FilePicker, MessageFiles, ticketError } from "./TicketFiles";

const CATEGORIES = ["bug", "question", "feature", "sync"];
const PRIORITIES = ["low", "normal", "high"];
const OPEN = ["open", "in_progress", "waiting"];
const TABS = {
  open: (s) => OPEN.includes(s),
  waiting: (s) => s === "waiting",
  closed: (s) => s === "closed",
  all: () => true,
};
const STATUS_TONE = { in_progress: "accent", waiting: "danger" };

// Демо-режим: тикеты живут в памяти страницы
export function TicketsDemo({ t, tickets: initial, records }) {
  const [tickets, setTickets] = useState(initial);
  const update = (id, patch) => setTickets((list) => list.map((x) => (x.id === id ? { ...x, updatedLabel: t.justNow, ...patch(x) } : x)));
  const message = (text, files) => ({ from: "me", atLabel: t.justNow, text, files: files.map((f) => ({ name: f.name })) });

  return (
    <TicketsView
      t={t}
      tickets={tickets}
      records={records}
      onCreate={async ({ text, files, ...data }) => {
        const id = Math.max(...tickets.map((x) => x.id)) + 1;
        setTickets((list) => [{ id, ...data, status: "open", updatedLabel: t.justNow, messages: [message(text, files)] }, ...list]);
        return id;
      }}
      onReply={async (id, text, files) =>
        update(id, (x) => ({ messages: [...x.messages, message(text, files)], status: x.status === "waiting" ? "in_progress" : x.status }))
      }
      onStatus={async (id, status) => update(id, () => ({ status }))}
    />
  );
}

// tickets: subject/text на нужном языке, подписи времени готовы (updatedLabel, atLabel).
// onCreate({ subject, category, priority, record, text, files }) → id; onReply(id, text, files);
// onStatus(id, "open" | "closed"); onRead(id) — открыт тикет с непрочитанным ответом.
// Все возвращают промис, ошибку показывает форма.
export function TicketsView({ t, tickets, records, onCreate, onReply, onStatus, onRead }) {
  const [tab, setTab] = useState("open");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState((tickets.find((x) => x.unread) ?? tickets.find((x) => OPEN.includes(x.status)))?.id);
  const [composing, setComposing] = useState(false);

  const visible = tickets
    .filter((x) => TABS[tab](x.status))
    .filter((x) => !category || x.category === category)
    .filter((x) => !query || `#${x.id} ${x.subject}`.toLowerCase().includes(query.toLowerCase()));

  const selected = tickets.find((x) => x.id === selectedId);

  const unreadId = !composing && selected?.unread ? selected.id : null;
  useEffect(() => {
    if (unreadId) onRead?.(unreadId);
  }, [unreadId, onRead]);

  async function create(data) {
    const id = await onCreate(data);
    setTab("open");
    setSelectedId(id);
    setComposing(false);
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4">
        <PageHeader
          title={t.title}
          meta={fill(t.openCount, { n: tickets.filter((x) => OPEN.includes(x.status)).length })}
          actions={
            <button
              type="button"
              onClick={() => setComposing(true)}
              className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-2.5"
            >
              + {t.newTicket}
            </button>
          }
        />
        <Tabs
          label={t.title}
          value={tab}
          onChange={setTab}
          items={Object.keys(TABS).map((id) => ({
            id,
            label: t.tabs[id],
            count: tickets.filter((x) => TABS[id](x.status)).length,
          }))}
        />
      </div>

      <div className="grid flex-1 items-start gap-3 p-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section className="gn-panel min-w-0 p-0">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <SearchInput label={t.searchPlaceholder} value={query} onChange={setQuery} className="w-[260px]" />
            <FilterSelect
              label={t.category}
              value={category}
              onChange={setCategory}
              options={[{ value: "", label: t.allCategories }, ...CATEGORIES.map((v) => ({ value: v, label: t.categories[v] }))]}
            />
          </div>

          {visible.length === 0 ? (
            <p className="m-0 border-t border-divider px-3 py-8 text-center text-muted">{t.empty}</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {visible.map((x) => {
                const active = !composing && x.id === selectedId;
                return (
                  <li key={x.id} className="border-t border-divider">
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedId(x.id);
                        setComposing(false);
                      }}
                      className={`flex w-full cursor-pointer flex-col gap-1 border-0 px-3 py-2.5 text-left font-[inherit] text-text ${
                        active ? "bg-accent-soft" : "bg-transparent hover:bg-bg"
                      }`}
                    >
                      <span className="flex items-baseline gap-2">
                        <span className="text-muted tabular-nums">#{x.id}</span>
                        <b className="min-w-0 flex-1 truncate">{x.subject}</b>
                        <span className="flex-none text-muted">{x.updatedLabel}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Tag tone={STATUS_TONE[x.status]}>{t.statuses[x.status]}</Tag>
                        <Tag>{t.categories[x.category]}</Tag>
                        {x.unread && <Tag tone="danger">{t.unread}</Tag>}
                        {x.priority === "high" && <Tag tone="danger">{t.priorities.high}</Tag>}
                        <span className="text-muted">· {fill(t.messagesCount, { n: x.messages.length })}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {composing ? (
          <NewTicketForm t={t} records={records} onCancel={() => setComposing(false)} onSubmit={create} />
        ) : selected ? (
          <TicketThread
            key={selected.id}
            x={selected}
            t={t}
            onReply={(text, files) => onReply(selected.id, text, files)}
            onToggleClose={() => onStatus(selected.id, selected.status === "closed" ? "open" : "closed")}
          />
        ) : (
          <p className="gn-panel m-0 px-3 py-8 text-center text-muted">{t.noSelection}</p>
        )}
      </div>
    </div>
  );
}

function TicketThread({ x, t, onReply, onToggleClose }) {
  const [reply, setReply] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const closed = x.status === "closed";

  async function run(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(ticketError(t, e));
    }
    setBusy(false);
  }

  return (
    <aside className="gn-panel flex flex-col gap-3 p-3 xl:sticky xl:top-16">
      <div>
        <p className="m-0 text-muted">#{x.id} · {t.categories[x.category]} · {t.priorities[x.priority]}</p>
        <h2 className="m-0 text-[15px] font-semibold">{x.subject}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Tag tone={STATUS_TONE[x.status]}>{t.statuses[x.status]}</Tag>
          {x.record && <Tag>{fill(t.linkedRecord, { id: x.record })}</Tag>}
        </div>
      </div>

      <ol className="m-0 flex list-none flex-col gap-2 border-t border-divider p-0 pt-3">
        {x.messages.map((m, i) => (
          <li
            key={i}
            className={`max-w-[90%] rounded-panel px-3 py-2 ${
              m.from === "me" ? "self-end bg-accent-soft" : "self-start border border-border bg-bg"
            }`}
          >
            <p className="m-0 mb-0.5 text-[11px] text-muted">
              {m.from === "me" ? t.you : t.support} · {m.atLabel}
            </p>
            <p className="m-0 break-words whitespace-pre-line">{m.text}</p>
            <MessageFiles t={t} files={m.files} />
          </li>
        ))}
      </ol>

      {!closed && (
        <form
          className="flex flex-col gap-2 border-t border-divider pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reply.trim() || busy) return;
            run(async () => {
              await onReply(reply.trim(), files);
              setReply("");
              setFiles([]);
            });
          }}
        >
          <textarea
            className="gn-input h-[76px] resize-y"
            aria-label={t.replyPlaceholder}
            placeholder={t.replyPlaceholder}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <FilePicker t={t} files={files} onChange={setFiles} />
          <button type="submit" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px]" disabled={!reply.trim() || busy}>
            {busy ? t.sending : t.send}
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="m-0 text-danger">
          {error}
        </p>
      )}
      <button type="button" className="gn-btn" disabled={busy} onClick={() => run(onToggleClose)}>
        {closed ? t.reopen : t.close}
      </button>
    </aside>
  );
}

function NewTicketForm({ t, records, onCancel, onSubmit }) {
  const [error, setError] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const subject = String(f.get("subject") || "").trim();
    const description = String(f.get("description") || "").trim();
    if (!subject) return setError(t.form.errSubject);
    if (!description) return setError(t.form.errDescription);
    setBusy(true);
    setError("");
    try {
      await onSubmit({
        subject,
        text: description,
        category: String(f.get("category")),
        priority: String(f.get("priority")),
        record: String(f.get("record") || "") || undefined,
        files,
      });
    } catch (err) {
      setError(ticketError(t, err));
      setBusy(false);
    }
  }

  return (
    <form className="gn-panel flex flex-col gap-3 p-3 xl:sticky xl:top-16" onSubmit={submit} noValidate>
      <h2 className="m-0 text-[15px] font-semibold">{t.form.title}</h2>
      <p className="m-0 -mt-2 text-muted">{t.form.hint}</p>

      <label className="gn-label">
        <span>{t.form.subject}</span>
        <input name="subject" className="gn-input" placeholder={t.form.subjectPlaceholder} />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="gn-label">
          <span>{t.category}</span>
          <select name="category" className="gn-input" defaultValue="question">
            {CATEGORIES.map((v) => (
              <option key={v} value={v}>{t.categories[v]}</option>
            ))}
          </select>
        </label>
        <label className="gn-label">
          <span>{t.form.priority}</span>
          <select name="priority" className="gn-input" defaultValue="normal">
            {PRIORITIES.map((v) => (
              <option key={v} value={v}>{t.priorities[v]}</option>
            ))}
          </select>
        </label>
      </div>

      <label className="gn-label">
        <span>{t.form.record}</span>
        <select name="record" className="gn-input" defaultValue="">
          <option value="">{t.form.noRecord}</option>
          {records.map((id) => (
            <option key={id} value={id}>{id}</option>
          ))}
        </select>
      </label>

      <label className="gn-label">
        <span>{t.form.description}</span>
        <textarea name="description" className="gn-input h-[120px] resize-y" placeholder={t.form.descriptionPlaceholder} />
      </label>

      <div className="gn-label">
        <span>{t.form.attachments}</span>
        <FilePicker t={t} files={files} onChange={setFiles} />
      </div>

      {error && (
        <div role="alert" className="rounded-[6px] border border-danger bg-danger-soft px-2.5 py-1.5 text-danger">
          {error}
        </div>
      )}

      <div className="flex gap-2">
        <button type="submit" className="gn-btn gn-btn-primary flex-1 min-[900px]:min-h-8 min-[900px]:py-[5px]" disabled={busy}>
          {busy ? t.sending : t.form.submit}
        </button>
        <button type="button" className="gn-btn" disabled={busy} onClick={onCancel}>
          {t.form.cancel}
        </button>
      </div>
    </form>
  );
}
