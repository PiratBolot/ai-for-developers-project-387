// Список Типов встреч (GLOSSARY) для гостя — шаг 1 экрана записи
// (прототип #21): название, описание, длительность; сортирует сервер.

import type { MeetingTypeDto } from "@/lib/api";
import { Badge } from "@/components/ui/badge";

type MeetingTypeListProps = {
  types: MeetingTypeDto[];
  onSelect: (type: MeetingTypeDto) => void;
};

export function MeetingTypeList({ types, onSelect }: MeetingTypeListProps) {
  if (types.length === 0) {
    return (
      <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">
        Пока нет ни одного Типа встречи — зайдите позже.
      </p>
    );
  }
  return (
    <div className="grid gap-3">
      {types.map((type) => (
        <button
          key={type.id}
          type="button"
          onClick={() => onSelect(type)}
          className="flex flex-col gap-2 rounded-xl bg-card p-4 text-left ring-1 ring-foreground/10 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span className="flex items-center justify-between gap-3">
            <span className="font-medium">{type.name}</span>
            <Badge variant="secondary">{type.durationMinutes} мин</Badge>
          </span>
          <span className="text-sm text-muted-foreground">{type.description}</span>
        </button>
      ))}
    </div>
  );
}
