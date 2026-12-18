// Результат Записи — созданная Встреча (ADR-0005, ADR-0006): тип, дата,
// время и Пояс календаря. «Добавить в календарь» и отмена/перенос вне урока.

import type { MeetingDto } from "@/lib/api";
import { formatDateLong, timeZoneLabel } from "@/lib/time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ResultPanelProps = {
  meeting: MeetingDto;
  timeZone: string;
  onRestart: () => void;
};

export function ResultPanel({ meeting, timeZone, onRestart }: ResultPanelProps) {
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
            <dd>{formatDateLong(meeting.date)}</dd>
          </div>
          <div className="grid grid-cols-[140px_1fr] gap-2">
            <dt className="text-muted-foreground">Время</dt>
            <dd>
              {meeting.startTime}–{meeting.endTime} · {timeZoneLabel(timeZone)}
            </dd>
          </div>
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
