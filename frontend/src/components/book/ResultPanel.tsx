// Результат Записи — созданная Встреча (ADR-0005, ADR-0006): тип, дата и время
// в Поясе гостя; если он отличается от Пояса календаря — ещё и время в Поясе
// календаря для сверки с Владельцем (ADR-0009). «Добавить в календарь» и
// отмена/перенос вне урока.

import type { MeetingDto } from "@/lib/api";
import {
  dateInZone,
  formatDateLong,
  formatTimeInZone,
  hhmmToMinutes,
  timeZoneLabel,
} from "@/lib/time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ResultPanelProps = {
  meeting: MeetingDto;
  /** Пояс календаря: в нём хранится Встреча. */
  calendarZone: string;
  guestZone: string;
  /** Момент начала Встречи; без него время показывается в Поясе календаря. */
  startsAt: Date | null;
  onRestart: () => void;
};

/** Дата, время и пояс Встречи в поясе [zone] по моменту её начала. */
function formatMeetingIn(meeting: MeetingDto, startsAt: Date, zone: string) {
  const durationMs = (hhmmToMinutes(meeting.endTime) - hhmmToMinutes(meeting.startTime)) * 60_000;
  const endsAt = new Date(startsAt.getTime() + durationMs);
  return {
    date: formatDateLong(dateInZone(startsAt, zone)),
    time: `${formatTimeInZone(startsAt, zone)}–${formatTimeInZone(endsAt, zone)} · ${timeZoneLabel(zone, startsAt.getTime())}`,
  };
}

export function ResultPanel({
  meeting,
  calendarZone,
  guestZone,
  startsAt,
  onRestart,
}: ResultPanelProps) {
  const shown =
    startsAt === null
      ? {
          date: formatDateLong(meeting.date),
          time: `${meeting.startTime}–${meeting.endTime} · ${timeZoneLabel(calendarZone)}`,
        }
      : formatMeetingIn(meeting, startsAt, guestZone);
  const inCalendarZone =
    startsAt !== null && guestZone !== calendarZone
      ? formatMeetingIn(meeting, startsAt, calendarZone)
      : null;
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <Badge variant="secondary" className="w-fit">
          Запись подтверждена
        </Badge>
        <CardTitle className="text-xl">{meeting.meetingType.name}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid gap-2 text-sm">
          <div className="grid grid-cols-[140px_1fr] gap-2">
            <dt className="text-muted-foreground">Дата</dt>
            <dd>{shown.date}</dd>
          </div>
          <div className="grid grid-cols-[140px_1fr] gap-2">
            <dt className="text-muted-foreground">Время</dt>
            <dd>{shown.time}</dd>
          </div>
          {inCalendarZone !== null && (
            <div className="grid grid-cols-[140px_1fr] gap-2">
              <dt className="text-muted-foreground">В Поясе календаря</dt>
              <dd>
                {inCalendarZone.date}, {inCalendarZone.time}
              </dd>
            </div>
          )}
          <div className="grid grid-cols-[140px_1fr] gap-2">
            <dt className="text-muted-foreground">Имя</dt>
            <dd>{meeting.guest.name}</dd>
          </div>
          <div className="grid grid-cols-[140px_1fr] gap-2">
            <dt className="text-muted-foreground">Почта</dt>
            <dd>{meeting.guest.email}</dd>
          </div>
          {meeting.guest.comment !== undefined && (
            <div className="grid grid-cols-[140px_1fr] gap-2">
              <dt className="text-muted-foreground">Комментарий</dt>
              <dd className="whitespace-pre-wrap">{meeting.guest.comment}</dd>
            </div>
          )}
        </dl>
        <Button variant="outline" className="w-fit" onClick={onRestart}>
          Записаться ещё
        </Button>
      </CardContent>
    </Card>
  );
}
