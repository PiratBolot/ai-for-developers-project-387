// Редактор Доступности по прототипу #22: семь дней недели с интервалами
// «HH:MM», Пояс календарь, одно атомарное сохранение недели кнопкой
// «Сохранить Доступность» (ADR-0002). Пересечения и недопустимые границы —
// инлайн-ошибки. Со списком Встреч (#29) — живые неблокирующие предупреждения
// (ADR-0007): число Встреч, остающихся вне новой недели (пересчитывается на
// каждую правку), и последствия смены Пояса календаря. PUT Встречи за окном
// не отклоняет — Встреча свершившийся факт.

import { useState } from "react";

import { ApiError, putAvailability, type AvailabilityDto, type MeetingDto } from "@/lib/api";
import { isContained, weekdayIndex } from "@/lib/time";
import {
  fieldErrorsToRecord,
  validateAvailability,
  WEEKDAY_KEYS,
  type AvailabilityInput,
  type FieldError,
  type IntervalInput,
  type WeekdayKey,
} from "@/lib/validation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const DAY_LABELS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

/** Быстрые варианты Пояса календаря; владелец может вписать любой IANA-пояс —
 *  контракт принимает его, правильность строки проверит зеркало правил
 *  (validateAvailability) и сервер (400, ADR-0005). */
const TIME_ZONE_OPTIONS = [
  "Europe/Moscow",
  "Europe/Kaliningrad",
  "Asia/Yekaterinburg",
  "Europe/London",
  "America/New_York",
  "UTC",
];

/** Имя списка быстрых вариантов для datalist. */
const TIME_ZONE_LIST_ID = "calendar-timezone-options";

type Draft = { timezone: string; days: IntervalInput[][] };

function dtoToDraft(dto: AvailabilityDto): Draft {
  return {
    timezone: dto.timezone,
    days: WEEKDAY_KEYS.map((key) => dto[key].map((interval) => ({ ...interval }))),
  };
}

function draftToInput(draft: Draft): AvailabilityInput {
  return {
    timezone: draft.timezone,
    ...WEEKDAY_KEYS.reduce<Record<WeekdayKey, IntervalInput[]>>(
      (acc, key, dayIndex) => ({ ...acc, [key]: draft.days[dayIndex] }),
      {} as Record<WeekdayKey, IntervalInput[]>,
    ),
  };
}

/** Русское склонение для счётчика: 1 Встреча, 2 Встречи, 5 Встреч. */
function pluralMeetings(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return "Встреча";
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "Встречи";
  }
  return "Встреч";
}

type WeekEditorProps = {
  initial: AvailabilityDto;
  /** Существующие Встречи (только будущие) — источник живых предупреждений
   *  о судьбе Встреч при изменении настроек (ADR-0007). */
  meetings: MeetingDto[];
};

export function WeekEditor({ initial, meetings }: WeekEditorProps) {
  const [draft, setDraft] = useState<Draft>(() => dtoToDraft(initial));
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // Пояс последнего сохранения: предупреждение о смене Пояса живёт, пока
  // изменение черновика не сохранено
  const [savedZone, setSavedZone] = useState(initial.timezone);

  // ADR-0007: существующие Встречи не пересчитываются — только живое
  // неблокирующее предупреждение; пересчёт на каждую правку черновика.
  // Семантика окон — та же, что при вычислении Слотов: интервалы дня слиты,
  // Встреча «вне новой недели», если её время целиком не помещается в окна.
  const uncovered = meetings.filter(
    (meeting) =>
      !isContained(meeting.startTime, meeting.endTime, draft.days[weekdayIndex(meeting.date)]),
  );
  const zoneChanged = draft.timezone !== savedZone;

  const setIntervalField = (
    dayIndex: number,
    intervalIndex: number,
    field: "start" | "end",
    value: string,
  ): void => {
    setDraft((prev) => ({
      ...prev,
      days: prev.days.map((day, di) =>
        di !== dayIndex
          ? day
          : day.map((interval, ii) =>
              ii !== intervalIndex ? interval : { ...interval, [field]: value },
            ),
      ),
    }));
  };

  const addInterval = (dayIndex: number): void => {
    setDraft((prev) => ({
      ...prev,
      days: prev.days.map((day, di) => (di !== dayIndex ? day : [...day, { start: "", end: "" }])),
    }));
  };

  const removeInterval = (dayIndex: number, intervalIndex: number): void => {
    setDraft((prev) => ({
      ...prev,
      days: prev.days.map((day, di) =>
        di !== dayIndex ? day : day.filter((_, ii) => ii !== intervalIndex),
      ),
    }));
  };

  const rowError = (dayIndex: number, intervalIndex: number): string | undefined => {
    const key = WEEKDAY_KEYS[dayIndex];
    const messages = [
      errors[`${key}[${intervalIndex}]`],
      errors[`${key}[${intervalIndex}].start`],
      errors[`${key}[${intervalIndex}].end`],
    ].filter((message): message is string => message !== undefined);
    return messages.length > 0 ? messages.join("; ") : undefined;
  };

  const handleSave = async (): Promise<void> => {
    if (saving) {
      return;
    }
    setSaved(false);
    const input = draftToInput(draft);
    // Зеркало правил клиента — сообщаем об ошибке до полёта запроса
    const clientErrors: FieldError[] = validateAvailability(input);
    if (clientErrors.length > 0) {
      setErrors(fieldErrorsToRecord(clientErrors));
      return;
    }
    setSaving(true);
    try {
      await putAvailability(input);
      setErrors({});
      setSaved(true);
      // Изменение Пояса сохранено — предупреждение о смене снимается
      setSavedZone(input.timezone);
    } catch (error) {
      // Подстраховка: серверные ошибки полей — инлайн
      if (error instanceof ApiError && error.status === 400 && error.errors !== undefined) {
        setErrors(fieldErrorsToRecord(error.errors));
      }
    } finally {
      setSaving(false);
    }
  };

  const intervalInputClass = (invalid: boolean): string =>
    cn(
      "h-8 w-20 rounded-lg border bg-background px-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
      invalid ? "border-destructive" : "border-input",
    );

  return (
    <div className="grid max-w-2xl gap-4">
      <label className="grid gap-1.5 text-sm font-medium">
        Пояс календаря
        {/* input + datalist, а не select: история 10 — менять Пояс календаря
            на любой IANA-пояс, а шесть быстрых вариантов — только подсказка.
            Неизвестную строку отвергает зеркало правил и сервер (400). */}
        <input
          list={TIME_ZONE_LIST_ID}
          value={draft.timezone}
          aria-invalid={errors.timezone === undefined ? undefined : true}
          onChange={(event) => setDraft((prev) => ({ ...prev, timezone: event.target.value }))}
          className="h-9 w-full max-w-xs rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        />
        <datalist id={TIME_ZONE_LIST_ID}>
          {TIME_ZONE_OPTIONS.map((zone) => (
            <option key={zone} value={zone} />
          ))}
        </datalist>
        {errors.timezone !== undefined && (
          <span className="text-xs font-normal text-destructive">{errors.timezone}</span>
        )}
        <span className="text-xs font-normal text-muted-foreground">
          Интервалы — локальные времена в этом поясе; смена пояса не пересчитывает их.
        </span>
      </label>

      <div className="grid gap-3">
        {DAY_LABELS.map((label, dayIndex) => {
          const key = WEEKDAY_KEYS[dayIndex];
          return (
            <div key={key} className="grid gap-2 rounded-xl bg-card p-3 ring-1 ring-foreground/10">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{label}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => addInterval(dayIndex)}
                  aria-label={`Добавить интервал (${label})`}
                >
                  + Интервал
                </Button>
              </div>
              {draft.days[dayIndex].length === 0 && (
                <p className="text-xs text-muted-foreground">День недоступен для записи.</p>
              )}
              {draft.days[dayIndex].map((interval, intervalIndex) => {
                const error = rowError(dayIndex, intervalIndex);
                return (
                  <div key={intervalIndex} className="grid gap-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="09:00"
                        maxLength={5}
                        value={interval.start}
                        aria-label={`${label}, интервал ${intervalIndex + 1}, начало`}
                        aria-invalid={error === undefined ? undefined : true}
                        className={intervalInputClass(error !== undefined)}
                        onChange={(event) =>
                          setIntervalField(dayIndex, intervalIndex, "start", event.target.value)
                        }
                      />
                      <span className="text-muted-foreground">–</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="17:00"
                        maxLength={5}
                        value={interval.end}
                        aria-label={`${label}, интервал ${intervalIndex + 1}, конец`}
                        aria-invalid={error === undefined ? undefined : true}
                        className={intervalInputClass(error !== undefined)}
                        onChange={(event) =>
                          setIntervalField(dayIndex, intervalIndex, "end", event.target.value)
                        }
                      />
                      <button
                        type="button"
                        aria-label={`Удалить интервал ${intervalIndex + 1} (${label})`}
                        onClick={() => removeInterval(dayIndex, intervalIndex)}
                        className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        ×
                      </button>
                    </div>
                    {error !== undefined && (
                      <span className="text-xs text-destructive">{error}</span>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {zoneChanged && (
        <p
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm"
        >
          Пояс календаря меняется: существующие Встречи не пересчитываются и останутся в Предстоящих
          в записанном времени — изменится только метка пояса. Новые Слоты будут считаться в новом
          поясе.
        </p>
      )}

      {uncovered.length > 0 && (
        <p
          role="status"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          Вне новой Доступности останется {uncovered.length} {pluralMeetings(uncovered.length)} —
          Встреча свершившийся факт: она не отменяется и не пересчитывается, а останется в
          Предстоящих.
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button type="button" disabled={saving} onClick={() => void handleSave()}>
          {saving ? "Сохраняем…" : "Сохранить Доступность"}
        </Button>
        {saved && <span className="text-sm text-muted-foreground">Доступность сохранена.</span>}
      </div>
    </div>
  );
}
