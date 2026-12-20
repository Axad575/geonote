"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, setBoot } from "./api/client";
import { withUploads } from "./file-store";

// Тикеты с сервера: свои (/tickets) или все (/admin/tickets). Пока страница на экране,
// список обновляется раз в 20 секунд — ответ появляется без перезагрузки.

const EVERY = 20000;

export function useTicketList(path) {
  const [state, setState] = useState({ tickets: null, error: null });
  // Каждое своё изменение обесценивает запрос списка, начатый до него
  const turn = useRef(0);

  const load = useCallback(() => {
    const mine = ++turn.current;
    return api("GET", path).then(
      ({ tickets }) => mine === turn.current && setState({ tickets, error: null }),
      (error) => mine === turn.current && setState((s) => ({ ...s, error }))
    );
  }, [path]);

  useEffect(() => {
    load();
    const tick = () => !document.hidden && load();
    const timer = setInterval(tick, EVERY);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  // Изменённый тикет — наверх списка, как на сервере (по времени изменения)
  const put = useCallback((ticket) => {
    turn.current++;
    setState((s) => ({ ...s, tickets: [ticket, ...(s.tickets ?? []).filter((x) => x.id !== ticket.id)] }));
    return ticket;
  }, []);

  // Запрос, в ответ на который приходит тикет целиком
  const send = useCallback(async (method, sub, body) => put((await api(method, `${path}${sub}`, body)).ticket), [path, put]);
  const sendWithFiles = useCallback((sub, body, files) => withUploads("tk", files, (ids) => send("POST", sub, { ...body, files: ids })), [send]);

  const markRead = useCallback(
    (id) => {
      // Сеанс «войти как» — только просмотр: отметка не ставится, это не ошибка
      api("POST", `${path}/${id}/read`)
        .then(({ unreadTickets }) => {
          turn.current++;
          setBoot("unreadTickets", unreadTickets);
          setState((s) => ({ ...s, tickets: s.tickets?.map((x) => (x.id === id ? { ...x, unread: false } : x)) ?? null }));
        })
        .catch(() => {});
    },
    [path]
  );

  return { ...state, reload: load, send, sendWithFiles, markRead };
}
