// Список Слотов выбранного дня (GLOSSARY): свободные старты, вычисленные
// сервером в Поясе календаря; Гостю время показано в Поясе гостя (ADR-0009),
// а Слот идентифицируется стартом «HH:MM» Пояса календаря. Пустой список —
// честный ответ занятого дня.
// Список — advisory-превью (ADR-0006): снапшот на момент выдачи, между выдачей
// и подтверждением Слот может «уйти» — это закрывает 409; инлайн-сообщения
// конфликта и прошедшего времени живут здесь, у зоны выбора.

import { formatTimeInZone, slotDayShiftLabel } from "@/lib/time";
import { cn } from "@/lib/utils";

/** Слот дня: старт «HH:MM» в Поясе календаря и тот же момент времени. */
export type SlotOption = { start: string; startsAt: Date };

export type SlotAlertKind = "conflict" | "past";

const ALERT_TEXT: Record<SlotAlertKind, string> = {
  conflict: "Это время только что заняли — выберите другое.",
  past: "Это время уже прошло — выберите другое.",
};

type SlotPickerProps = {
  slots: SlotOption[];
  /** День Слотов «YYYY-MM-DD» в Поясе календаря — база пометок «завтра»/«вчера». */
  date: string;
  guestZone: string;
  selected: string | null;
  alert?: SlotAlertKind | null;
  onSelect: (start: string) => void;
};

export function SlotPicker({
  slots,
  date,
  guestZone,
  selected,
  alert = null,
  onSelect,
}: SlotPickerProps) {
  return (
    <div className="flex flex-col gap-3">
      {alert !== null && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {ALERT_TEXT[alert]}
        </p>
      )}
      {slots.length === 0 ? (
        <p className="max-w-md rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          В этот день свободных Слотов нет — выберите другой день.
        </p>
      ) : (
        <div className="flex max-w-md flex-wrap gap-2">
          {slots.map(({ start, startsAt }) => {
            const dayShift = slotDayShiftLabel(startsAt, guestZone, date);
            return (
              <button
                key={start}
                type="button"
                onClick={() => onSelect(start)}
                aria-pressed={start === selected}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                  start === selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background hover:bg-muted",
                )}
              >
                {formatTimeInZone(startsAt, guestZone)}
                {dayShift !== null && <span className="text-xs opacity-70">{dayShift}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
