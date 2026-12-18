// Лента из 14 чипов — Окно записи (GLOSSARY): сегодня и следующие 13 дней
// Пояса календаря (ADR-0004). Занятый день — день без единого Слота для
// выбранного Типа встречи; клик по нему честно показывает пустой список.

import { dayChipParts } from "@/lib/time";
import { cn } from "@/lib/utils";

export type DayStripDay = { date: string; isToday: boolean; busy: boolean };

type DayStripProps = {
  days: DayStripDay[];
  selected: string | null;
  loading: boolean;
  onSelect: (date: string) => void;
};

export function DayStrip({ days, selected, loading, onSelect }: DayStripProps) {
  if (loading) {
    return (
      <div className="flex flex-wrap gap-2" aria-label="Загружаем дни">
        {Array.from({ length: 14 }, (_, index) => (
          <div key={index} className="h-[4.25rem] w-14 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {days.map((day) => {
        const parts = dayChipParts(day.date);
        const isSelected = day.date === selected;
        const ariaLabel = `${parts.weekday}, ${parts.day} ${parts.month}${day.isToday ? ", сегодня" : ""} — ${day.busy ? "Слотов нет" : "есть Слоты"}`;
        return (
          <button
            key={day.date}
            type="button"
            onClick={() => onSelect(day.date)}
            aria-pressed={isSelected}
            aria-label={ariaLabel}
            className={cn(
              "flex h-[4.25rem] w-14 flex-col items-center justify-center gap-0.5 rounded-lg border text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
              day.busy
                ? "border-transparent bg-muted text-muted-foreground"
                : "border-border bg-background hover:border-primary/40 hover:bg-muted/50",
              isSelected && "border-primary bg-primary/10 ring-2 ring-primary",
            )}
          >
            <span className="text-xs">{parts.weekday}</span>
            <span className={cn("font-medium", day.busy && "line-through")}>{parts.day}</span>
            <span className="text-[10px] text-muted-foreground">
              {day.isToday ? "сегодня" : parts.month}
            </span>
          </button>
        );
      })}
    </div>
  );
}
