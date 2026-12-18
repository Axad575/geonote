import { cookies } from "next/headers";
import { connection } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { AccessNotice } from "./AccessNotice";

// Читает cookie — рендерится в Suspense. Клиенту уходит только почта, не токены.
export async function AccessNoticeSlot({ lang, t }) {
  await connection();
  const session = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  return <AccessNotice lang={lang} t={t} viewingAs={session?.impersonator ? session.email : null} />;
}
