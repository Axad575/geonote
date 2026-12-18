import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevSystemLive } from "@/components/dev/DevLive";
import { serviceTone, StatusTag } from "@/components/dev/Status";
import { Panel, Row } from "@/components/ui/Panel";
import { devBackups, devErrors, devServices, devSync } from "@/lib/dev-data";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.system.title };
}

export default async function DevSystemPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const t = dict.dev.system;
  if (process.env.GN_API_URL) {
    return (
      <>
        <DevTopbar lang={lang} title={t.title} dict={dict} />
        <DevSystemLive lang={lang} t={t} tl={dict.dev.live} status={dict.dev.serviceStatus} />
      </>
    );
  }

  const dt = (iso, withTime = true) =>
    new Date(iso).toLocaleString(lang, withTime ? { dateStyle: "short", timeStyle: "short" } : { dateStyle: "short" });

  return (
    <>
      <DevTopbar lang={lang} title={t.title} dict={dict} />
      <main className="flex flex-col gap-3 p-4">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
          {devServices.map((s) => (
            <section key={s.id} className="gn-panel p-3">
              <div className="mb-1 flex items-center gap-2">
                <h2 className="m-0 flex-1 text-[13px] font-semibold">{s.name}</h2>
                <StatusTag tone={serviceTone[s.status]}>{dict.dev.serviceStatus[s.status]}</StatusTag>
              </div>
              {s.metrics.map(([key, value]) => (
                <p key={key} className="m-0 text-muted">
                  {t.metrics[key]}: <span className="text-text tabular-nums">{value}</span>
                </p>
              ))}
            </section>
          ))}
        </div>

        <div className="flex flex-wrap items-start gap-3">
          <Panel title={t.sync.title} className="min-w-[260px] flex-1">
            <ul className="m-0 list-none p-0">
              <Row aside={devSync.pending}>{t.sync.pending}</Row>
              <Row aside={devSync.errors24}>{t.sync.errors24}</Row>
              <Row aside={devSync.conflicts24}>{t.sync.conflicts24}</Row>
            </ul>
          </Panel>
          <Panel title={t.backups.title} className="min-w-[260px] flex-1">
            <ul className="m-0 list-none p-0">
              <Row aside={dt(devBackups.full)}>{t.backups.full}</Row>
              <Row aside={dt(devBackups.wal)}>{t.backups.wal}</Row>
              <Row aside={dt(devBackups.restoreCheck, false)}>{t.backups.restoreCheck}</Row>
            </ul>
          </Panel>
          <Panel title={t.errors.title} className="min-w-[320px] flex-[1.4]">
            <ul className="m-0 list-none p-0">
              {devErrors.map((e) => (
                <Row key={e.key} aside={`×${e.count}`}>
                  <span className="tabular-nums text-muted">{e.at}</span> · {e.source} · {t.errors[e.key]}
                </Row>
              ))}
            </ul>
          </Panel>
        </div>
      </main>
    </>
  );
}
