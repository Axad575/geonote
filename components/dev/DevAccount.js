import { cookies } from "next/headers";
import { connection } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// Почта вошедшего разработчика. Читает cookie — поэтому рендерится в Suspense.
export async function DevAccount({ label }) {
  // Проверка срока сессии сравнивает с текущим временем — только во время запроса
  await connection();
  const session = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) return null;
  return (
    <p className="m-0 mb-1 border-t border-divider px-2 pt-2 text-[12px] text-muted">
      {label}
      <br />
      <span className="block truncate text-text" title={session.email}>
        {session.email}
      </span>
    </p>
  );
}
