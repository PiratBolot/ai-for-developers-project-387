// Карточка Встречи из Предстоящих по прототипу #22: тип, дата, время «как
// записано», Данные гостя с Комментарием (ADR-0003, ADR-0007).

import type { MeetingDto } from "@/lib/api";
import { formatDateLong } from "@/lib/time";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type MeetingCardProps = {
  meeting: MeetingDto;
};

export function MeetingCard({ meeting }: MeetingCardProps) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{meeting.meetingType.name}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {formatDateLong(meeting.date)} · {meeting.startTime}–{meeting.endTime}
        </p>
      </CardHeader>
      <CardContent className="grid gap-1 text-sm">
        <p>{meeting.guest.name}</p>
        <p className="text-muted-foreground">{meeting.guest.email}</p>
        {meeting.guest.comment !== undefined && (
          <p className="mt-1 rounded-lg bg-muted px-2 py-1 text-sm whitespace-pre-wrap">
            «{meeting.guest.comment}»
          </p>
        )}
      </CardContent>
    </Card>
  );
}
