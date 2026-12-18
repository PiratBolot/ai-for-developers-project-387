// Экран «Предстоящие встречи» по прототипу #22: будущие Встречи всех Типов
// одним списком по времени (ADR-0005). Время — «как записано» с меткой
// текущего Пояса календаря; смена Пояса существующие Встречи не пересчитывает
// (ADR-0007).

import { useEffect, useState } from "react";

import { getAvailability, listMeetings, type MeetingDto } from "@/lib/api";
import { timeZoneLabel } from "@/lib/time";
import { MeetingCard } from "@/components/owner/MeetingCard";

type MeetingsState = { status: "loading" } | { status: "ready"; meetings: MeetingDto[] };

export function MeetingsPage() {
  const [state, setState] = useState<MeetingsState>({ status: "loading" });
  const [loadError, setLoadError] = useState(false);
  const [calendarZone, setCalendarZone] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Пояс календаря — из Доступности (ADR-0004): метка времени «как записано»
    listMeetings()
      .then((meetings) => {
        if (!cancelled) {
          setState({ status: "ready", meetings });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
        }
      });
    getAvailability()
      .then((availability) => {
        if (!cancelled) {
          setCalendarZone(availability.timezone);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="flex flex-col gap-6 py-2">
      <div className="flex flex-col items-start gap-3">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">Предстоящие встречи</h1>
        <p className="max-w-xl text-muted-foreground">
          Будущие Встречи всех Типов одним списком, по времени.
          {calendarZone !== null && (
            <> Время — в Поясе календаря: {timeZoneLabel(calendarZone)}.</>
          )}{" "}
          Показывается как записано на момент Записи; смена Пояса календаря не пересчитывает
          существующие Встречи.
        </p>
      </div>

      {loadError ? (
        <p role="alert" className="max-w-2xl rounded-xl border border-dashed p-6 text-center">
          Не удалось загрузить Предстоящие встречи — обновите страницу.
        </p>
      ) : state.status === "loading" ? (
        <div className="grid max-w-2xl gap-3" aria-label="Загружаем Предстоящие встречи">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-24 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : state.meetings.length === 0 ? (
        <p className="max-w-2xl rounded-xl border border-dashed p-6 text-center text-muted-foreground">
          Предстоящих Встреч нет.
        </p>
      ) : (
        <div className="grid max-w-2xl gap-3">
          {state.meetings.map((meeting) => (
            <MeetingCard key={meeting.id} meeting={meeting} />
          ))}
        </div>
      )}
    </section>
  );
}
