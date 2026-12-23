import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CloudRain, AlertTriangle, CalendarClock, ChevronRight, CheckCheck, CircleDollarSign, Palmtree, Pin, Plus, Scissors, Sprout, Wallet } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { markJump } from "@/lib/jump-back";
import { Beat2 } from "@/lib/first-screen";
import { toast } from "sonner";
import { htmlToNote } from "@/components/rich-notes";
import { HoyLayout } from "@/components/hoy-clients";
import { SampleTryButton } from "@/components/sample-data";
import { AppShell } from "@/components/app-shell";
import { keepable } from "@/lib/keep-tabs";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { OffDayDialog, shiftToMonday, useRareDay } from "@/components/off-day-ask";
import { DensityScope, DensityToggle, useDensity, useQuadCols } from "@/components/density-toggle";
import { Hint } from "@/components/hint";
import { FigureTap, useFigureInfo, type Figure } from "@/components/figure-info";
import { ScrollTop } from "@/components/scroll-top";
import { JobCard, invalidateLawn } from "@/components/job-card";
import { ReorderableJobs } from "@/components/reorder-jobs";
import { WeatherChip } from "@/components/weather-chip";
import { DayNightSwitch } from "@/components/day-night-switch";
import { Button } from "@/components/ui/button";
import { ReasonChips } from "@/components/reason-chips";
import { SettleDay } from "@/components/settle-day";
import { WorkDayCard } from "@/components/work-day";
import { MessageComposer } from "@/components/message-composer";
import { addDaysISO, todayISO, vacationHonored } from "@/lib/dates";
import { viewGrid } from "@/lib/density";
import { PackedGrid } from "@/components/wide-layout";
import { formatDay, formatLongDay, money, weekdayOptions } from "@/lib/format";
import { useI18n, reasonLabel, useTx } from "@/lib/i18n";
import { isHechoConfirmSkipped, setHechoConfirmSkipped, subscribeHechoConfirm } from "@/lib/hecho-confirm";
import { fireJobReminders } from "@/lib/reminders";
import { getDashboard, getSettings, listPinnedNotes, postponeAccumulated, savePad, shiftForRain } from "@/lib/server/lawn";
import type { JobRow } from "@/lib/types";
import { STOP_REASONS } from "@/lib/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  component: keepable("/", function HomeRoute() {
    return (
      <DensityScope scope="hoy">
        <Home />
      </DensityScope>
    );
  }),
});

function Home() {
  const today = todayISO();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => getDashboard(),
    staleTime: 8_000,
  });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => getSettings() });
  const pins = useQuery({
    queryKey: ["pad-pins"],
    queryFn: () => listPinnedNotes(),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const [unpinNote, setUnpinNote] = useState<{ id: number; title: string } | null>(null);
  const data = q.data;
  const [skip, setSkip] = useState(false);
  const [askAll, setAskAll] = useState(false);
  const [askSkip, setAskSkip] = useState(false);
  const [accDate, setAccDate] = useState(addDaysISO(today, 1));
  const [accReason, setAccReason] = useState("");
  const [askAcc, setAskAcc] = useState<"overdue" | "today" | null>(null);
  const rare = useRareDay();
  const [rareMove, setRareMove] = useState<null | { iso: string; kind: "sunday" | "free"; run: (iso: string) => void }>(null);
  const [jumpToday, setJumpToday] = useState(0);
  const [jumpLate, setJumpLate] = useState(0);
  const { openFigure, figureNode } = useFigureInfo();
  const [jumpDone, setJumpDone] = useState(0);
  const [askRain, setAskRain] = useState(false);
  const [stopReason, setStopReason] = useState("Lluvia");
  const { t, locale } = useI18n();
  const tx = useTx();
  const [rainReady, setRainReady] = useState<{
    date: string;
    text: string;
    people: { id: number; name: string; phone: string | null; date: string }[];
  } | null>(null);

  useEffect(() => {
    const read = () => setSkip(isHechoConfirmSkipped(today));
    read();
    return subscribeHechoConfirm(read);
  }, [today]);

  useEffect(() => {
    if (!data || !settings.data?.remindersEnabled) return;
    fireJobReminders([...data.overdue, ...data.today], {
      enabled: true,
      minutesBefore: settings.data.reminderMinutes,
      businessName: settings.data.businessName,
    });
  }, [data, settings.data]);

  const accMut = useMutation({
    mutationFn: (v: { scope: "overdue" | "today"; date: string }) =>
      postponeAccumulated({ data: { date: v.date, scope: v.scope, reason: accReason } }),
    onSuccess: async (res) => {
      // 1.5.96 (BZ-33): agrupado por la fecha REAL de cada trabajo.
      const byDate = new Map<string, string[]>();
      for (const m of res.moves) { const l = byDate.get(m.date) ?? []; l.push(m.name); byDate.set(m.date, l); }
      const parts = [...byDate.entries()].map(([d, ns]) => `${ns.slice(0, 4).join(", ")}${ns.length > 4 ? "…" : ""} → ${formatLongDay(d)}`);
      if (parts.length) toast.success(tx(`${res.moved} pasados: ${parts.join(" · ")}`, `${res.moved} moved: ${parts.join(" · ")}`));
      if (res.failed > 0) toast.warning(tx(`${res.failed} no se pudieron mover y quedaron en su día.`, `${res.failed} could not be moved and stayed on their day.`));
      setAskAcc(null);
      await invalidateLawn(qc);
    },
  });

  const rainMut = useMutation({
    mutationFn: () => shiftForRain({ data: { reason: stopReason || "Lluvia" } }),
    onSuccess: async (res) => {
      setAskRain(false);
      const when = formatLongDay(res.date);
      const shown = reasonLabel(locale, res.reason);
      const come = t("stop.come").replace("{date}", when);
      const text =
        res.reason === "Lluvia"
          ? `${t("stop.msgRain")} ${come}`
          : `${t("stop.msgOther")} ${shown}. ${come}`;
      setRainReady({ date: res.date, text, people: res.people });
      toast.success(
        res.moved
          ? t("stop.moved").replace("{n}", String(res.moved)).replace("{date}", when)
          : t("stop.none"),
      );
      await invalidateLawn(qc);
    },
    onError: () => toast.error(t("stop.fail")),
  });

  const pendingToday = data?.today.length ?? 0;

  return (
    <AppShell
      title={t("nav.today")}
      titleExtra={
        // 1.4.69 (no lonely rows): the date sits on the title line instead of a row of its own.
        <span className="bz-title-date" aria-label={formatLongDay(today)}>
          <span className="is-long">{formatLongDay(today)}</span>
          <span className="is-short">{formatDay(today, "EEE d MMM")}</span>
        </span>
      }
      action={
        <span className="inline-flex items-center gap-3">
          <WeatherChip />
          <span className="mr-2 grid w-10 shrink-0 place-items-center">
            <DayNightSwitch />
          </span>
          <Button asChild size="sm" className="ml-1 hidden sm:inline-flex">
            <Link to="/nuevo">
              <Plus />
              {tx("Cliente", "Client")}
            </Link>
          </Button>
        </span>
      }
    >
      <ScrollTop aboveFab />
      <HoyLayout
        head={
          <>
      {pins.data && pins.data.length > 0 ? (
        <section data-present="hoy-nota-fijada" className="mb-4 rounded-xl border-l-4 border-primary bg-surface px-3 py-2 shadow-card">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">{tx("Notas fijadas", "Pinned notes")}</p>
          <ul>
            {pins.data.map((note) => {
              const line = htmlToNote(note.body).split("\n").find((row) => row.trim()) ?? "";
              return (
                <li key={note.id} className="flex min-h-11 items-center gap-1">
                  <button
                    type="button"
                    aria-label={tx("Quitar nota fijada", "Unpin note")}
                    onClick={() => setUnpinNote({ id: note.id, title: note.title || tx("Nota", "Note") })}
                    className="grid size-10 shrink-0 place-items-center rounded-full text-primary"
                  >
                    <Pin className="size-4 fill-current" />
                  </button>
                  <Link to="/notas" search={{ page: note.id, back: "hoy" }} className="min-w-0 flex-1 py-2">
                    <span className="block truncate text-sm font-semibold">{note.title || tx("Nota", "Note")}</span>
                    {line ? <span className="block truncate text-xs text-muted">{line}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {settings.data?.vacationStart && vacationHonored(settings.data.vacationStart, settings.data.vacationEnd) ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border-l-4 border-pending bg-pending-bg p-3">
          <Palmtree className="mt-0.5 size-5 shrink-0 text-pending" />
          <div className="min-w-0">
            <p className="font-semibold text-pending">{tx("Modo vacaciones", "Vacation mode")}</p>
            <p className="text-sm text-muted">
              {tx(
                `Del ${formatLongDay(settings.data.vacationStart)} al ${formatLongDay(settings.data.vacationEnd ?? settings.data.vacationStart)}. El trabajo se movió al regreso. Cámbialo en Ajustes.`,
                `From ${formatLongDay(settings.data.vacationStart)} to ${formatLongDay(settings.data.vacationEnd ?? settings.data.vacationStart)}. The work moved to the return date. Change it in Settings.`,
              )}
            </p>
          </div>
        </div>
      ) : null}

      <section className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatLink
          onPress={() => { markJump(); setJumpToday((n) => n + 1); }}
          label={tx("Cortes hoy", "Cuts today")}
          value={String(data?.stats.pendingToday ?? "—")}
          hint={tx("Toca para ver los patios de hoy", "Tap to see today's yards")}
          tone="due"
          icon={<Scissors className="size-4" />}
        />
        <StatLink
          onPress={() => {
            if ((data?.stats.overdueCount ?? 0) === 0) {
              toast(tx("No hay patios atrasados.", "There are no late yards."));
              return;
            }
            markJump();
            setJumpLate((n) => n + 1);
          }}
          label={tx("Atrasados", "Late")}
          value={String(data?.stats.overdueCount ?? "—")}
          figure={{
            title: tx("Atrasados", "Late"),
            body: tx(
              "Trabajos que ya pasaron su día y siguen sin hacerse. Se quedan fijos arriba en Hoy hasta que los haces o los mueves.",
              "Jobs whose day has passed and are still not done. They stay pinned at the top of Today until you do them or move them.",
            ),
            topic: "hoy",
          }}
          onFigure={openFigure}
          hint={tx("Se quedan fijos arriba en Hoy", "They stay pinned at the top of Today")}
          tone="late"
          warn={(data?.stats.overdueCount ?? 0) > 0}
          icon={<AlertTriangle className="size-4" />}
        />
        <StatLink
          to="/cobros"
          search={{ view: "owing" }}
          hash="lista"
          label={tx("Por cobrar", "To collect")}
          value={data ? money(data.stats.outstanding) : "—"}
          figure={{
            title: tx("Por cobrar", "To collect"),
            body: tx(
              "Todo lo que te deben hoy: la suma de los saldos de tus clientes activos. Los archivados y los de la lista negra no cuentan.",
              "Everything you are owed today: the sum of your active clients' balances. Archived clients and the blacklist do not count.",
            ),
            topic: "por-cobrar",
          }}
          onFigure={openFigure}
          hint={tx("Toca para ver esos clientes", "Tap to see those clients")}
          tone="cut"
          icon={<Wallet className="size-4" />}
        />
        <StatLink
          onPress={() => { markJump(); setJumpDone((n) => n + 1); }}
          label={tx("Hechos hoy", "Done today")}
          value={String(data?.stats.doneToday ?? "—")}
          hint={tx("Abre la lista de lo ya hecho hoy", "Opens the list of what is already done today")}
          tone="done"
          icon={<CircleDollarSign className="size-4" />}
        />
      </section>

      {q.isLoading && <ListSkeleton />}
      {q.isError && (
        <p className="rounded-lg bg-late-bg px-4 py-3 text-sm text-late">
          {tx("No se pudo cargar la agenda. Prueba a recargar.", "Could not load the schedule. Try reloading.")}
        </p>
      )}

          </>
        }
        empty={data && data.stats.activeClients === 0 ? <EmptyState /> : null}
        wideTools={
          <div className="bz-hoy-toolgrid">
            <WorkDayCard />
            <section className="bz-hoy-acts rounded-xl bg-surface shadow-card" aria-label={tx("Cambios del día", "Day changes")}>
              <p className="bz-hoy-acts-kicker">{tx("Cambios del día", "Day changes")}</p>
              <DayAct
                tone="hold"
                spot="parar-dia"
                icon={<CloudRain />}
                label={t("stop.button")}
                sub={tx("Pasa los patios de hoy y avisa", "Moves today's yards and lets them know")}
                onPress={() => setAskRain(true)}
              />
              <DayAct
                tone="late"
                icon={<AlertTriangle />}
                label={tx("Pasar atrasados", "Move late ones")}
                sub={
                  (data?.overdue.length ?? 0) > 0
                    ? tx(`${data?.overdue.length} sin hacer de días pasados`, `${data?.overdue.length} left from past days`)
                    : tx("No hay nada atrasado", "Nothing is late")
                }
                disabled={(data?.overdue.length ?? 0) === 0}
                onPress={() => setAskAcc("overdue")}
              />
              <DayAct
                tone="due"
                spot="pasar-pendientes"
                icon={<CalendarClock />}
                label={tx("Pasar los de hoy", "Move today's jobs")}
                sub={
                  pendingToday > 0
                    ? tx(`${pendingToday} pendientes para hoy`, `${pendingToday} pending today`)
                    : tx("Nada pendiente hoy", "Nothing pending today")
                }
                disabled={pendingToday === 0}
                onPress={() => setAskAcc("today")}
              />
            </section>
          </div>
        }
        tools={
          <>
      {data && (data.overdue.length > 0 || pendingToday > 0) ? (
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-lg" data-spot="pasar-pendientes">
          {/* 1.4.69: tone controls with an icon (were plain boxes that read as loose text at night). */}
          <button type="button" className="bz-actbtn is-late" disabled={data.overdue.length === 0} onClick={() => setAskAcc("overdue")}>
            <AlertTriangle aria-hidden />
            {tx("Pasar atrasados", "Move late ones")}
          </button>
          <button type="button" className="bz-actbtn is-due" disabled={pendingToday === 0} onClick={() => setAskAcc("today")}>
            <CalendarClock aria-hidden />
            {tx("Pasar los de hoy", "Move today's jobs")}
          </button>
        </div>
      ) : null}
      <WorkDayCard />
      <button type="button" className="bz-actbtn is-hold mb-4 w-full" data-spot="parar-dia" onClick={() => setAskRain(true)}>
        <CloudRain aria-hidden />
        {t("stop.button")}
      </button>
          </>
        }
        extra={rainReady && rainReady.people.length > 0 ? (
          <>
      {rainReady && rainReady.people.length > 0 ? (
        <section className="mb-4 rounded-xl border-l-4 border-hold bg-hold-bg p-3">
          <p className="font-semibold text-hold">{tx("Mensajes listos por la lluvia", "Messages ready for the rain")}</p>
          <p className="mt-1 text-sm text-muted">
            {tx(
              rainReady.people.every((p) => p.date === rainReady.date)
                ? `Los patios de hoy pasaron al ${formatLongDay(rainReady.date)}. El clima sigue siendo el de Miami hasta que lo pidas. Tú envías cada mensaje.`
                : `Cada patio pasó a su día: revisa la fecha en cada mensaje. El clima sigue siendo el de Miami hasta que lo pidas. Tú envías cada mensaje.`,
              rainReady.people.every((p) => p.date === rainReady.date)
                ? `Today's yards moved to ${formatLongDay(rainReady.date)}. The weather stays Miami's until you ask for it. You send each message.`
                : `Each yard moved to its own day: check the date in each message. The weather stays Miami's until you ask for it. You send each message.`,
            )}
          </p>
          <textarea
            value={rainReady.text}
            onChange={(e) => setRainReady({ ...rainReady, text: e.target.value })}
            rows={3}
            className="mt-2 w-full rounded-md bg-surface px-3 py-2 text-sm"
          />
          <ul className="mt-2 grid gap-2">
            {rainReady.people.map((person) =>
              person.phone ? (
                <li key={person.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-semibold">{person.name}</span>
                  <span className="flex shrink-0 gap-1">
                    {/* 1.5.96 (BZ-33): el mensaje de cada cliente lleva SU fecha real. */}
                    <MessageComposer phone={person.phone} name={person.name} compact initialText={person.date === rainReady.date ? rainReady.text : rainReady.text.replace(formatLongDay(rainReady.date), formatLongDay(person.date))} />
                    <MessageComposer
                      phone={person.phone}
                      name={person.name}
                      compact
                      channel="whatsapp"
                      initialText={person.date === rainReady.date ? rainReady.text : rainReady.text.replace(formatLongDay(rainReady.date), formatLongDay(person.date))}
                    />
                  </span>
                </li>
              ) : (
                <li key={person.id} className="text-sm text-muted">
                  {tx(`${person.name} no tiene teléfono.`, `${person.name} has no phone.`)}
                </li>
              ),
            )}
          </ul>
        </section>
      ) : null}
          </>
        ) : null}
        list={data ? (
        <DayBoard
          overdue={data.overdue}
          todayJobs={data.today}
          todayDone={data.todayDone}
          upcoming={data.upcoming}
          today={today}
          focusToday={jumpToday}
          focusLate={jumpLate}
          focusDone={jumpDone}
          skip={skip}
          onSkip={(checked) => (checked ? setAskSkip(true) : setHechoConfirmSkipped(false, today))}
          onAskAll={() => setAskAll(true)}
        />
      ) : null}
      />

      {/* 1.6.72 (Oscar): el + también resta --bz-dock-drop — la columna derecha baja
          entera con el escritorio, así Subir queda siempre ARRIBA del +, nunca encima
          (la 1.6.71 bajó Subir solo y lo montó sobre el +). La misma resta vive en los
          demás botones de esta familia: Clientes, Fichero, Nota nueva y la pastilla
          de deshacer de Agenda. */}
      <Link
        to="/nuevo"
        className="alive-fab fixed right-4 bottom-[calc(5.25rem+var(--bz-chin)-var(--bz-dock-drop,0px))] z-20 grid size-14 place-items-center rounded-full bg-primary text-primary-fg shadow-card md:hidden"
        aria-label={tx("Añadir cliente", "Add client")}
      >
        <Plus className="size-6" />
      </Link>

      <SettleDay jobs={data?.today ?? []} open={askAll} onClose={() => setAskAll(false)} />
      <ConfirmDialog
        open={askSkip}
        title={tx("¿Sin confirmación hoy?", "Skip confirming today?")}
        description={tx(
          "En Hoy, si marcas esta casilla y haces click en Hecho, no te pedirá confirmación adicional. Mañana vuelve a funcionar normal.",
          "On Today, if you check this box and tap Done, it won't ask for extra confirmation. Tomorrow it works normally again.",
        )}
        icon={<CheckCheck />}
        iconTone="primary"
        confirmLabel={tx("Activar", "Turn on")}
        cancelLabel={tx("Cancelar", "Cancel")}
        onConfirm={() => {
          setAskSkip(false);
          setHechoConfirmSkipped(true, today);
        }}
        onCancel={() => setAskSkip(false)}
      />
      <ConfirmDialog
        front
        open={unpinNote != null}
        title={tx("¿Quitar esta nota de Hoy?", "Unpin this note from Today?")}
        description={tx(
          `${unpinNote?.title ?? "La nota"} deja de estar fijada. Sigue en el bloc.`,
          `${unpinNote?.title ?? "The note"} is no longer pinned. It stays in the notepad.`,
        )}
        confirmLabel={tx("Sí, quitar", "Yes, unpin")}
        onConfirm={() => {
          const id = unpinNote?.id;
          setUnpinNote(null);
          if (!id) return;
          void savePad({ data: { pageId: id, pinned: false } }).then(async () => {
            await qc.invalidateQueries({ queryKey: ["pad-pins"] });
            await qc.invalidateQueries({ queryKey: ["pad"] });
            toast(tx("Ya no está fijada", "Unpinned"));
          });
        }}
        onCancel={() => setUnpinNote(null)}
      />
      <ConfirmDialog
        open={Boolean(askAcc)}
        title={
          askAcc === "today"
            ? tx("¿Pasar los pendientes de hoy?", "Move today's pending jobs?")
            : tx("¿Pasar el trabajo atrasado?", "Move the late work?")
        }
        hint={
          <Hint compact topic={askAcc === "today" ? "pasar-pendientes" : "pasar-atrasado"} />
        }
        description={
          <div className="grid gap-2">
            <p>{tx("Elige el día. La razón es opcional.", "Pick the day. The reason is optional.")}</p>
            <Input type="date" value={accDate} onChange={(e) => setAccDate(e.target.value)} />
            <ReasonChips value={accReason} onChange={setAccReason} />
          </div>
        }
        confirmLabel={tx("Sí, pasar", "Yes, move")}
        pending={accMut.isPending}
        onConfirm={() => {
          if (!askAcc) return;
          // 1.6.26 (Prejuicio R8, R9B-3): la guardia del día raro
          // vive también en Hoy — la misma pregunta que Agenda hace
          // desde su puerta gemela antes de caer en un domingo o
          // día libre; desde aquí se pasaba todo sin preguntar.
          const kind = rare.kindOf(accDate);
          const scope = askAcc;
          if (kind) {
            setRareMove({ iso: accDate, kind, run: (iso) => accMut.mutate({ scope, date: iso }) });
            return;
          }
          accMut.mutate({ scope, date: accDate });
        }}
        onCancel={() => setAskAcc(null)}
      />
      <OffDayDialog
        iso={rareMove?.iso ?? null}
        kind={rareMove?.kind ?? null}
        pending={accMut.isPending}
        onKeep={() => {
          const job = rareMove;
          setRareMove(null);
          if (job) job.run(job.iso);
        }}
        onMonday={() => {
          const job = rareMove;
          setRareMove(null);
          if (job) job.run(shiftToMonday(job.iso));
        }}
        onClose={() => setRareMove(null)}
      />
      <ConfirmDialog
        open={askRain}
        title={t("stop.title")}
        description={
          <div className="grid gap-2">
            <p>{t("stop.help")}</p>
            <ReasonChips value={stopReason} onChange={setStopReason} reasons={STOP_REASONS} />
          </div>
        }
        confirmLabel={stopReason === "Lluvia" ? t("stop.rain") : t("stop.other")}
        pending={rainMut.isPending}
        onConfirm={() => rainMut.mutate()}
        onCancel={() => setAskRain(false)}
      />
      {figureNode}
    </AppShell>
  );
}

function DayBoard({
  overdue,
  todayJobs,
  todayDone,
  upcoming,
  today,
  focusToday,
  focusLate,
  focusDone,
  skip,
  onSkip,
  onAskAll,
}: {
  overdue: JobRow[];
  todayJobs: JobRow[];
  todayDone: JobRow[];
  upcoming: JobRow[];
  today: string;
  focusToday: number;
  focusLate: number;
  focusDone: number;
  skip: boolean;
  onSkip: (checked: boolean) => void;
  onAskAll: () => void;
}) {
  const tx = useTx();
  const density = useDensity();
  const cols = useQuadCols();
  const tiles = viewGrid(density, cols, "gap-2");
  const tight = viewGrid(density, cols, "gap-1.5");
  const pinned = [...overdue, ...todayJobs, ...upcoming].filter((j) => j.pinned && j.status === "pending");
  const pinnedIds = new Set(pinned.map((j) => j.id));
  const late = overdue.filter((j) => !pinnedIds.has(j.id));
  const todayPending = todayJobs.filter((j) => !pinnedIds.has(j.id));
  const horizon = addDaysISO(today, 6);
  const days = Array.from({ length: 7 }, (_, i) => addDaysISO(today, i));
  const byDate = new Map<string, JobRow[]>(days.map((date) => [date, []]));
  byDate.set(today, todayPending);
  for (const job of upcoming) {
    if (pinnedIds.has(job.id)) continue;
    if (job.scheduledDate <= today || job.scheduledDate > horizon) continue;
    const list = byDate.get(job.scheduledDate) ?? [];
    list.push(job);
    byDate.set(job.scheduledDate, list);
  }
  const ordered = days.map((date) => [date, byDate.get(date) ?? []] as const);
  const keys = ["late", ...ordered.map(([date]) => date)];
  const [open, setOpen] = useState<string[]>([today]);

  useEffect(() => {
    if (!focusToday) return;
    setOpen([today]);
    const t = window.setTimeout(() => {
      document.getElementById("dia-hoy")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 30);
    return () => window.clearTimeout(t);
  }, [focusToday, today]);

  useEffect(() => {
    if (!focusLate) return;
    const t = window.setTimeout(() => {
      document.getElementById("en-la-mira")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 30);
    return () => window.clearTimeout(t);
  }, [focusLate]);

  useEffect(() => {
    if (!focusDone) return;
    const el = document.getElementById("hechos-hoy") as HTMLDetailsElement | null;
    if (el) el.open = true;
    const t = window.setTimeout(() => {
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 30);
    return () => window.clearTimeout(t);
  }, [focusDone]);


  function toggle(key: string) {
    setOpen((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  return (
    <div className="mb-6 grid gap-2">
      <div className="mb-1 grid gap-2">
        <DensityToggle />
      </div>

      {pinned.length > 0 ? (
        <section id="en-la-mira" className="bz-pinned rounded-xl p-2">
          {/* 1.4.69: kicker and its note share one line, no extra row. 1.5.23 (Oscar): the note flows in a
              column AFTER the chip (flex in .bz-pinned-head) — both of its lines live after the bubble,
              never below it, so the section stands one line shorter. 1.5.55 (Oscar): the column read as a
              mounted stack on the phone — the head is a plain paragraph again and the note flows after
              the chip at full width (see .bz-pinned-head in styles.css). */}
          <p className="bz-pinned-head">
            <span className="bz-pinned-kicker">
              <Pin aria-hidden />
              {tx("Fijados", "Pinned")}
              <b>{pinned.length}</b>
            </span>{" "}
            <span className="bz-pinned-note">
              {tx(
                "Atrasados y alto riesgo se quedan aquí solos, hasta que los resuelvas.",
                "Late and high risk stay here on their own until you resolve them.",
              )}
            </span>
          </p>
          <PackedGrid density={density} quadCols={cols} gapClass="gap-1.5">
            {pinned.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </PackedGrid>
        </section>
      ) : null}

      {late.length > 0 ? (
        <DayFold
          title={tx("Atrasados", "Late")}
          count={late.length}
          open={open.includes("late")}
          tone="late"
          onToggle={() => toggle("late")}
        >
          <PackedGrid density={density} quadCols={cols} gapClass="gap-2">
            {late.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </PackedGrid>
        </DayFold>
      ) : null}

      {/* 1.5.56: two-beat mount (lib/first-screen) — Fijados and Atrasados arrive with the page;
          the day folds below and «Hechos hoy» land a breath later, under the slide-in. */}
      <Beat2>
      {ordered.map(([date, items]) => {
        const isToday = date === today;
        const label = isToday
          ? tx("Hoy", "Today")
          : (weekdayOptions().find((w) => w.value === new Date(`${date}T12:00:00Z`).getUTCDay())?.label ?? date);
        return (
          <div key={date} className="grid gap-2">
            {isToday ? (
              <label className="ml-3 flex items-center gap-1.5 justify-self-start text-xs font-semibold text-muted">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={keys.length > 0 && keys.every((key) => open.includes(key))}
                  aria-label={tx("Desplegar todo", "Expand all")}
                  onChange={(e) => setOpen(e.target.checked ? keys : [])}
                />
                {tx("Desplegar todo", "Expand all")}
                <Hint topic="desplegar-hoy" />
              </label>
            ) : null}
            <DayFold
            id={isToday ? "dia-hoy" : undefined}
            spot={isToday ? "hoy" : undefined}
            spotAlt={isToday ? "hecho propina todos pasar-pendientes" : undefined}
            title={isToday ? tx("Hoy", "Today") : `${label} ${date.slice(8)}`}
            count={items.length}
            open={open.includes(date)}
            tone={isToday ? "today" : "plain"}
            onToggle={() => toggle(date)}
            extra={
              isToday && items.length > 1 ? (
                <Button variant="outline" size="sm" data-spot="todos" onClick={onAskAll}>
                  <CheckCheck />
                  {tx("Todos", "All")}
                </Button>
              ) : null
            }
          >
            {isToday && items.length > 0 ? (
              <div className="mb-2 flex items-start justify-between gap-3 rounded-xl bg-sun px-3 py-2.5">
                <label className="flex min-h-11 flex-1 items-center gap-2 text-sm leading-snug font-medium">
                  <input
                    type="checkbox"
                    checked={skip}
                    onChange={(e) => onSkip(e.target.checked)}
                    className="size-5 shrink-0 accent-primary"
                  />
                  {tx("Sin confirmación extra por hoy", "No extra confirmation for today")}
                </label>
                <Hint topic="sin-confirmacion" />
              </div>
            ) : null}
            {items.length === 0 ? (
              <p className="px-1 text-sm text-muted">
                {isToday
                  ? todayDone.length > 0
                    ? tx("Ya no quedan cortes pendientes para hoy.", "There are no pending cuts left for today.")
                    : tx("No hay cortes pendientes para hoy.", "There are no pending cuts for today.")
                  : tx("Sin patios este día.", "No yards this day.")}
              </p>
            ) : isToday ? (
              <ReorderableJobs jobs={items} enabled={items.length > 1} />
            ) : (
              <PackedGrid density={density} quadCols={cols} gapClass="gap-2">
                {items.map((job) => (
                  <JobCard key={job.id} job={job} />
                ))}
              </PackedGrid>
            )}
          </DayFold>
          </div>
        );
      })}

      <details id="hechos-hoy" className="rounded-xl bg-surface shadow-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-3 text-sm font-semibold text-done [&::-webkit-details-marker]:hidden">
          {tx("Hechos hoy", "Done today")}
          <span className="rounded-full bg-done-bg px-2 py-0.5 text-xs">{todayDone.length}</span>
        </summary>
        <div className={cn(tight, "px-2 pb-2")}>
          {todayDone.length === 0 ? (
            <p className="col-span-full px-1 py-2 text-sm text-muted">{tx("Todavía no hay patios hechos hoy.", "No yards are done yet today.")}</p>
          ) : (
            todayDone.map((job) => <JobCard key={job.id} job={job} />)
          )}
        </div>
      </details>
      </Beat2>
    </div>
  );
}

function DayFold({
  title,
  count,
  open,
  tone,
  onToggle,
  extra,
  children,
  id,
  spot,
  spotAlt,
}: {
  title: string;
  count: number;
  open: boolean;
  tone: "late" | "today" | "plain";
  onToggle: () => void;
  extra?: ReactNode;
  children: ReactNode;
  id?: string;
  /** Manual topics this block is the place for ("Ver en la app" highlight). */
  spot?: string;
  spotAlt?: string;
}) {
  const tx = useTx();
  return (
    <section
      id={id}
      data-spot={spot}
      data-spot-alt={spotAlt}
      className={cn(
        "bz-dayfold overflow-hidden rounded-xl bg-surface shadow-card",
        tone === "late" && "ring-1 ring-late/40 is-late",
        tone === "today" && "ring-1 ring-today/40 is-today",
      )}
    >
      <div className="bz-dayfold-head flex min-h-12 items-center gap-2 px-3">
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span
            key={tone === "today" ? `t-${open}` : undefined}
            className={cn(
              "font-display text-lg font-semibold",
              tone === "late" && "text-late",
              tone === "today" && "text-today bz-today-title",
            )}
          >
            {title}
          </span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
              tone === "late" ? "bg-late text-primary-fg" : tone === "today" ? "bg-today text-primary-fg" : "bg-primary text-primary-fg",
            )}
          >
            {count}
          </span>
        </button>
        {extra}
        <button type="button" aria-label={open ? tx("Cerrar día", "Close day") : tx("Abrir día", "Open day")} onClick={onToggle} className="rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-fg/80 ring-1 ring-border">
          {open ? tx("Cerrar", "Close") : tx("Abrir", "Open")}
        </button>
      </div>
      {open ? <div className="border-t border-border px-2 py-2">{children}</div> : null}
    </section>
  );
}


function StatLink({
  to,
  search,
  hash,
  onPress,
  label,
  value,
  hint,
  tone,
  warn,
  icon,
  figure,
  onFigure,
}: {
  to?: "/agenda" | "/cobros" | "/clientes";
  search?: Record<string, string>;
  hash?: string;
  onPress?: () => void;
  label: string;
  value: string;
  hint: string;
  tone: "today" | "late" | "money" | "done" | "due" | "soil" | "cut";
  warn?: boolean;
  icon: ReactNode;
  figure?: Figure;
  onFigure?: (fig: Figure) => void;
}) {
  // Stat skin: the old 4px left bar stays as a transparent spacer (same metrics);
  // the tone rides in --stat-tone (hairline contour, icon chip, label ink).
  const tones = {
    today: "border-l-4 bz-stat-today bg-today-bg",
    late: "border-l-4 bz-stat-late bg-late-bg",
    money: "border-l-4 bz-stat-money bg-money-bg",
    done: "border-l-4 bz-stat-done bg-done-bg",
    due: "border-l-4 bz-stat-due bg-due-bg",
    soil: "border-l-4 bz-stat-soil bg-soil-bg",
    cut: "border-l-4 bz-stat-cut bz-cut-bg",
  };
  const className = cn(
    "alive-stat bz-stat relative block w-full min-h-24 min-w-0 touch-manipulation rounded-xl p-3 text-left transition-[transform,box-shadow] duration-150 active:scale-[0.98] sm:p-4",
    tones[tone],
    warn && "bz-stat-warn",
  );
  const inner = (
    <>
      <p className="bz-stat-label flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted uppercase">
        {icon}
        {label}
      </p>
      <p
        key={value}
        className={cn(
          "alive-num mt-1 font-display text-2xl font-semibold tabular-nums",
          (warn || tone === "late") && "text-late",
          tone === "money" && "text-money",
          tone === "due" && "text-due",
          tone === "soil" && "text-soil",
          tone === "cut" && "bz-cut-ink",
          tone === "done" && "text-done",
          tone === "today" && "text-today",
        )}
      >
        {figure && onFigure ? (
          <FigureTap label={label} onTap={() => onFigure(figure)} className="pointer-events-auto">
            {value}
          </FigureTap>
        ) : (
          value
        )}
      </p>
      <p className="bz-stat-sub mt-1 text-xs leading-snug text-muted">{hint}</p>
    </>
  );
  // 1.6.34 (censo A.1/A.2): con cifra que se explica, la tarjeta se
  // parte en dos gestos — el fondo entero sigue llevando a su sitio
  // (enlace estirado) y la cifra, encima, abre su tarjeta. Sin cifra,
  // la tarjeta es la de siempre, intacta.
  if (figure && onFigure) {
    return (
      <div className={cn(className, "relative")}>
        {to ? (
          <Link to={to} search={search as never} hash={hash} className="absolute inset-0 z-0 rounded-xl" aria-label={label} />
        ) : (
          <button type="button" onClick={onPress} className="absolute inset-0 z-0 rounded-xl" aria-label={label} />
        )}
        <div className="pointer-events-none relative z-10">{inner}</div>
      </div>
    );
  }
  if (onPress || !to) {
    return (
      <button type="button" onClick={onPress} className={className}>
        {inner}
      </button>
    );
  }
  return (
    <Link to={to} search={search as never} hash={hash} className={className}>
      {inner}
    </Link>
  );
}

function DayAct({
  tone,
  icon,
  label,
  sub,
  disabled,
  onPress,
  spot,
}: {
  spot?: string;
  tone: "hold" | "late" | "due";
  icon: ReactNode;
  label: string;
  sub: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <button type="button" data-spot={spot} className={cn("bz-hoy-act", `is-${tone}`)} disabled={disabled} onClick={onPress}>
      <span className="bz-hoy-act-ic" aria-hidden>
        {icon}
      </span>
      <span className="bz-hoy-act-txt">
        <span className="bz-hoy-act-label">{label}</span>
        <span className="bz-hoy-act-sub">{sub}</span>
      </span>
      <ChevronRight className="bz-hoy-act-go" aria-hidden />
    </button>
  );
}

function ListSkeleton() {
  return (
    <div className="grid gap-3">
      <div className="h-28 animate-pulse rounded-xl bg-surface-2" />
      <div className="h-28 animate-pulse rounded-xl bg-surface-2" />
    </div>
  );
}

function EmptyState() {
  const tx = useTx();
  return (
    <div className="bz-frame mb-8 rounded-xl bg-surface px-5 py-8 text-center">
      <Sprout className="mx-auto mb-3 size-8 text-primary" />
      <h2 className="font-display text-xl font-semibold">{tx("Empieza por un cliente", "Start with a client")}</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm text-muted">
        {tx(
          "Añade el patio, el precio y el día de inicio. La app arma sola la agenda de cada mes.",
          "Add the yard, the price, and the start day. The app builds each month's schedule on its own.",
        )}
      </p>
      <Button asChild className="mt-5">
        <Link to="/nuevo">{tx("Añadir primer cliente", "Add the first client")}</Link>
      </Button>
      <div className="mt-2">
        <SampleTryButton />
      </div>
    </div>
  );
}
