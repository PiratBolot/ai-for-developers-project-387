// Выбор Пояса гостя (ADR-0009): по умолчанию пояс браузера, Гость может найти
// другой IANA-пояс по названию или смещению и вернуться к поясу по умолчанию.
// Выбор живёт в состоянии страницы — между визитами не сохраняется.

import { useMemo, useState } from "react";

import { filterTimeZoneOptions, timeZoneOptions } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Сколько найденных поясов показывать: полный список — сотни строк. */
const MAX_VISIBLE = 50;

type TimeZonePickerProps = {
  guestZone: string;
  calendarZone: string;
  /** Момент, на который считаются смещения в списке: тот же, что в подсказке о поясе. */
  referenceMoment?: number;
  /** Показывается ли пояс по умолчанию — тогда «вернуться» не нужно. */
  isDefault: boolean;
  /** Подпись действия возврата: «Вернуться к поясу браузера». */
  resetLabel: string;
  onSelect: (zone: string) => void;
  onReset: () => void;
};

export function TimeZonePicker({
  guestZone,
  calendarZone,
  referenceMoment,
  isDefault,
  resetLabel,
  onSelect,
  onReset,
}: TimeZonePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const options = useMemo(
    () => (open ? timeZoneOptions([guestZone, calendarZone], referenceMoment) : []),
    [open, guestZone, calendarZone, referenceMoment],
  );
  const matches = useMemo(() => filterTimeZoneOptions(options, query), [options, query]);

  const close = (): void => {
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
        >
          Сменить пояс
        </Button>
        {!isDefault && (
          <Button type="button" variant="ghost" size="sm" onClick={onReset}>
            {resetLabel}
          </Button>
        )}
      </div>
      {open && (
        <div className="flex max-w-md flex-col gap-2 rounded-xl border p-3">
          <input
            type="search"
            aria-label="Поиск пояса"
            placeholder="Например, Tokyo или UTC+9"
            value={query}
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
            className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          {matches.length === 0 ? (
            <p className="text-sm text-muted-foreground">Такого пояса нет — уточните запрос.</p>
          ) : (
            <ul aria-label="Часовые пояса" className="flex max-h-60 flex-col overflow-y-auto">
              {matches.slice(0, MAX_VISIBLE).map((option) => (
                <li key={option.value}>
                  <button
                    type="button"
                    aria-pressed={option.value === guestZone}
                    onClick={() => {
                      onSelect(option.value);
                      close();
                    }}
                    className={cn(
                      "w-full rounded-md px-2 py-1.5 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                      option.value === guestZone && "bg-primary/10 font-medium",
                    )}
                  >
                    {option.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {matches.length > MAX_VISIBLE && (
            <p className="text-xs text-muted-foreground">
              Показаны первые {MAX_VISIBLE} из {matches.length} — уточните запрос.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
