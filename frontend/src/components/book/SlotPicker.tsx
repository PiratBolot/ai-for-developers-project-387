// Список Слотов выбранного дня (GLOSSARY): свободные старты «HH:MM»,
// вычисленные сервером. Пустой список — честный ответ занятого дня.
// Список — advisory-превью (ADR-0006): снапшот на момент выдачи, между выдачей
// и подтверждением Слот может «уйти» — это закрывает 409; инлайн-сообщения
// конфликта и прошедшего времени живут здесь, у зоны выбора.

import { cn } from "@/lib/utils";

export type SlotAlertKind = "conflict" | "past";

const ALERT_TEXT: Record<SlotAlertKind, string> = {
  conflict: "Это время только что заняли — выберите другое.",
  past: "Это время уже прошло — выберите другое.",
};

type SlotPickerProps = {
  starts: string[];
  selected: string | null;
  alert?: SlotAlertKind | null;
  onSelect: (start: string) => void;
};

export function SlotPicker({ starts, selected, alert = null, onSelect }: SlotPickerProps) {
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
      {starts.length === 0 ? (
        <p className="max-w-md rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          В этот день свободных Слотов нет — выберите другой день.
        </p>
      ) : (
        <div className="flex max-w-md flex-wrap gap-2">
          {starts.map((start) => (
            <button
              key={start}
              type="button"
              onClick={() => onSelect(start)}
              aria-pressed={start === selected}
              className={cn(
                "h-8 rounded-lg border px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                start === selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background hover:bg-muted",
              )}
            >
              {start}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
