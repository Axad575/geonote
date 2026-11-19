"use client";

import { useRef } from "react";
import { useServerInsertedHTML } from "next/navigation";

// Скрипт, который вставляется в HTML документа на сервере и выполняется
// при разборе страницы, до первой отрисовки. В дерево React он не попадает,
// поэтому при переходах по сайту (например, смене языка) React не пытается
// создать <script> заново и не выдаёт предупреждение.
// Подходит для скриптов, работающих с документом целиком (тема, редирект).
export function InlineScript({ html }) {
  const inserted = useRef(false);

  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return <script dangerouslySetInnerHTML={{ __html: html }} />;
  });

  return null;
}
