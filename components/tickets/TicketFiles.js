"use client";

import { useRef, useState } from "react";
import { openFile } from "@/lib/file-store";
import { fill } from "@/lib/i18n/fill";
import { MAX_UPLOAD_MB } from "@/lib/library-store";

// Вложения тикетов — общее для пользователя и консоли разработчика. t — словарь tickets.

const MAX_FILES = 5; // как на сервере (server/src/tickets.js)

export const ticketError = (t, e) => t.errors[e?.code] ?? t.errors.failed;

export function FilePicker({ t, files, onChange }) {
  const input = useRef(null);
  const [error, setError] = useState("");

  const add = (list) => {
    const next = [...files, ...list];
    const big = next.find((f) => f.size > MAX_UPLOAD_MB * 1024 * 1024);
    if (next.length > MAX_FILES) return setError(fill(t.errors.tooMany, { n: MAX_FILES }));
    if (big) return setError(fill(t.errors.tooBig, { name: big.name, mb: MAX_UPLOAD_MB }));
    setError("");
    onChange(next);
  };

  return (
    <div className="flex flex-col items-start gap-1.5 font-normal">
      {files.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {files.map((f, i) => (
            <li key={i} className="gn-tag flex max-w-full items-center gap-1">
              <span className="truncate">{f.name}</span>
              <button
                type="button"
                className="cursor-pointer border-0 bg-transparent p-0 px-0.5 text-muted hover:text-danger"
                aria-label={fill(t.removeFile, { name: f.name })}
                onClick={() => onChange(files.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <span className="flex flex-wrap items-center gap-2">
        <button type="button" className="gn-btn gn-btn-sm" onClick={() => input.current?.click()}>
          {t.attach}
        </button>
        <span className="text-[12px] text-muted">{fill(t.filesLimit, { n: MAX_FILES, mb: MAX_UPLOAD_MB })}</span>
      </span>
      <input
        ref={input}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          add([...e.target.files]);
          e.target.value = "";
        }}
      />
      {error && (
        <span role="alert" className="text-danger">
          {error}
        </span>
      )}
    </div>
  );
}

// Файлы сообщения. В демо-режиме есть только имена — открыть нечего
export function MessageFiles({ t, files }) {
  const [error, setError] = useState(false);
  if (!files?.length) return null;
  const open = async (f) => setError(!(await openFile(f.id, f.name).catch(() => false)));
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {files.map((f, i) =>
        f.id ? (
          <button key={f.id} type="button" className="gn-btn gn-btn-sm max-w-full" onClick={() => open(f)}>
            <span className="truncate">{f.name}</span>
          </button>
        ) : (
          <span key={i} className="gn-tag">
            {f.name}
          </span>
        )
      )}
      {error && (
        <span role="alert" className="w-full text-danger">
          {t.errors.openFile}
        </span>
      )}
    </div>
  );
}
