"use client";

import { useState } from "react";
import { PageHeader, Tag } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";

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

// tickets: subject/text уже на нужном языке, подписи времени посчитаны на сервере
export function TicketsView({ t, tickets: initial, records }) {
  const [tickets, setTickets] = useState(initial);
  const [tab, setTab] = useState("open");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState(initial.find((x) => OPEN.includes(x.status))?.id);
  const [composing, setComposing] = useState(false);

  const visible = tickets
    .filter((x) => TABS[tab](x.status))
    .filter((x) => !category || x.category === category)
    .filter((x) => !query || `#${x.id} ${x.subject}`.toLowerCase().includes(query.toLowerCase()));

  const selected = tickets.find((x) => x.id === selectedId);

  function update(id, patch) {
    setTickets((list) => list.map((x) => (x.id === id ? { ...x, ...patch(x) } : x)));
  }

  function create(data) {
    const id = Math.max(...tickets.map((x) => x.id)) + 1;
    setTickets((list) => [
      {
        id,
        ...data,
        status: "open",
        updatedLabel: t.justNow,
        messages: [{ from: "me", atLabel: t.justNow, text: data.description }],
      },
      ...list,
    ]);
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
            onReply={(text) =>
              update(selected.id, (x) => ({
                messages: [...x.messages, { from: "me", atLabel: t.justNow, text }],
                status: x.status === "waiting" ? "in_progress" : x.status,
                updatedLabel: t.justNow,
              }))
            }
            onToggleClose={() =>
              update(selected.id, (x) => ({ status: x.status === "closed" ? "open" : "closed", updatedLabel: t.justNow }))
            }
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
  const closed = x.status === "closed";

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
            <p className="m-0">{m.text}</p>
          </li>
        ))}
      </ol>

      {!closed && (
        <form
          className="flex flex-col gap-2 border-t border-divider pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reply.trim()) return;
            onReply(reply.trim());
            setReply("");
          }}
        >
          <textarea
            className="gn-input h-[76px] resize-y"
            aria-label={t.replyPlaceholder}
            placeholder={t.replyPlaceholder}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <button type="submit" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px]" disabled={!reply.trim()}>
            {t.send}
          </button>
        </form>
      )}

      <button type="button" className="gn-btn" onClick={onToggleClose}>
        {closed ? t.reopen : t.close}
      </button>
    </aside>
  );
}

function NewTicketForm({ t, records, onCancel, onSubmit }) {
  const [error, setError] = useState("");

  function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const subject = String(f.get("subject") || "").trim();
    const description = String(f.get("description") || "").trim();
    if (!subject) return setError(t.form.errSubject);
    if (!description) return setError(t.form.errDescription);
    // TODO: отправить на сервер вместе с вложениями
    onSubmit({
      subject,
      description,
      category: String(f.get("category")),
      priority: String(f.get("priority")),
      record: String(f.get("record") || "") || undefined,
    });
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

      <label className="gn-label">
        <span>{t.form.attachments}</span>
        <input type="file" name="files" multiple className="text-muted file:mr-2 file:cursor-pointer file:rounded-[6px] file:border file:border-border file:bg-surface file:px-2.5 file:py-1 file:font-[inherit] file:text-text" />
      </label>

      {error && (
        <div role="alert" className="rounded-[6px] border border-danger bg-danger-soft px-2.5 py-1.5 text-danger">
          {error}
        </div>
      )}

      <div className="flex gap-2">
        <button type="submit" className="gn-btn gn-btn-primary flex-1 min-[900px]:min-h-8 min-[900px]:py-[5px]">
          {t.form.submit}
        </button>
        <button type="button" className="gn-btn" onClick={onCancel}>
          {t.form.cancel}
        </button>
      </div>
    </form>
  );
}
