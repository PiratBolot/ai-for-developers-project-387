// Экран записи гостя по прототипу #21: список Типов встреч → после выбора
// карточка типа слева, справа лента из 14 дней Окна записи (ADR-0004) →
// Слоты → форма Данных гостя → результат. Слоты, Окно записи и день в ленте —
// в Поясе календаря (ADR-0004); Гостю время показано в Поясе гостя (ADR-0009):
// по умолчанию пояс браузера, а без него — Пояс календаря.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  ApiError,
  createMeeting,
  getAvailability,
  listMeetingTypes,
  listSlots,
  type MeetingDto,
  type MeetingTypeDto,
  type SlotsDto,
} from "@/lib/api";
import {
  bookingWindow,
  defaultGuestZone,
  isSupportedTimeZone,
  readBrowserTimeZone,
  timeZoneLabel,
} from "@/lib/time";
import { fieldErrorsToRecord, validateGuestInput } from "@/lib/validation";
import { DayStrip, type DayStripDay } from "@/components/book/DayStrip";
import {
  GuestForm,
  type GuestFieldErrors,
  type GuestFormValues,
} from "@/components/book/GuestForm";
import { MeetingTypeList } from "@/components/book/MeetingTypeList";
import { ResultPanel } from "@/components/book/ResultPanel";
import { SlotPicker, type SlotAlertKind, type SlotOption } from "@/components/book/SlotPicker";
import { TimeZonePicker } from "@/components/book/TimeZonePicker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type TypesState = { status: "loading" } | { status: "ready"; types: MeetingTypeDto[] };

/** Слоты дня: старт Пояса календаря в паре с тем же моментом времени (`startsAt`). */
function toSlotOptions(response: SlotsDto): SlotOption[] {
  return response.starts.map((start, index) => ({ start, startsAt: response.startsAt[index] }));
}

export function BookPage() {
  const [typesState, setTypesState] = useState<TypesState>({ status: "loading" });
  const [calendarZone, setCalendarZone] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [selectedType, setSelectedType] = useState<MeetingTypeDto | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [slotsByDate, setSlotsByDate] = useState<Record<string, SlotOption[]>>({});
  const [daysLoading, setDaysLoading] = useState(false);
  const [guestValues, setGuestValues] = useState<GuestFormValues>({
    name: "",
    email: "",
    comment: "",
  });
  const [fieldErrors, setFieldErrors] = useState<GuestFieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ meeting: MeetingDto; startsAt: Date | null } | null>(null);
  const [alert, setAlert] = useState<SlotAlertKind | null>(null);
  const [chosenZone, setChosenZone] = useState<string | null>(null);
  const browserZone = useMemo(() => readBrowserTimeZone(), []);
  const refreshSeq = useRef(0);
  const slotZoneRef = useRef<HTMLDivElement>(null);

  // Шаг 1 — Типы встреч (ADR-0005: сортирует сервер) и Пояс календаря из
  // Доступности (ADR-0004): по нему строится Окно записи и метки времени.
  useEffect(() => {
    let cancelled = false;
    Promise.all([listMeetingTypes(), getAvailability()])
      .then(([types, availability]) => {
        if (cancelled) {
          return;
        }
        setTypesState({ status: "ready", types });
        setCalendarZone(availability.timezone);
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

  /** Занятость всех 14 дней Окна записи для выбранного Типа (advisory-превью,
   *  ADR-0006): список Слотов — снапшот, истина — POST /meetings. */
  const refreshDays = useCallback(async (type: MeetingTypeDto, timeZone: string): Promise<void> => {
    const seq = refreshSeq.current + 1;
    refreshSeq.current = seq;
    const dates = bookingWindow(timeZone);
    const responses = await Promise.all(dates.map((date) => listSlots(type.id, date)));
    if (seq !== refreshSeq.current) {
      return;
    }
    const byDate: Record<string, SlotOption[]> = {};
    for (const response of responses) {
      byDate[response.date] = toSlotOptions(response);
    }
    setSlotsByDate(byDate);
    setDaysLoading(false);
    setSelectedSlot(null);
    // Первый день с Слотами выбирается сам; если таких нет — день не выбран
    setSelectedDate(dates.find((date) => byDate[date].length > 0) ?? null);
  }, []);

  useEffect(() => {
    if (selectedType === null || calendarZone === null) {
      return;
    }
    void refreshDays(selectedType, calendarZone);
  }, [selectedType, calendarZone, refreshDays]);

  const handleSelectType = (type: MeetingTypeDto): void => {
    setSelectedType(type);
    setSelectedDate(null);
    setSelectedSlot(null);
    setResult(null);
    setAlert(null);
    setSlotsByDate({});
    setDaysLoading(true);
  };

  const handleBackToTypes = (): void => {
    setSelectedType(null);
    setSelectedDate(null);
    setSelectedSlot(null);
    setResult(null);
    setAlert(null);
    setSlotsByDate({});
  };

  const handleSelectDate = (date: string): void => {
    setSelectedDate(date);
    setSelectedSlot(null);
    setAlert(null);
    // Немое обновление снапшота Слотов дня (advisory-превью, ADR-0006)
    if (selectedType !== null) {
      listSlots(selectedType.id, date)
        .then((response) => {
          setSlotsByDate((prev) => ({ ...prev, [response.date]: toSlotOptions(response) }));
        })
        .catch(() => {
          // Снапшот остаётся прежним — истина на POST /meetings
        });
    }
  };

  const handleSelectSlot = (start: string): void => {
    setSelectedSlot(start);
    setAlert(null);
    setFieldErrors({});
  };

  const handleSubmit = async (): Promise<void> => {
    if (selectedType === null || selectedDate === null || selectedSlot === null || submitting) {
      return;
    }
    // Зеркало правил ADR-0003 — об ошибке сообщаем до полёта запроса
    const errors = validateGuestInput(guestValues);
    if (errors.length > 0) {
      setFieldErrors(fieldErrorsToRecord<keyof GuestFieldErrors>(errors, "guest."));
      return;
    }
    const comment = guestValues.comment.trim();
    setSubmitting(true);
    try {
      const meeting = await createMeeting({
        meetingTypeId: selectedType.id,
        date: selectedDate,
        startTime: selectedSlot,
        // Пустой после trim Комментарий не отправляется вовсе (ADR-0003)
        guest:
          comment.length > 0
            ? { name: guestValues.name, email: guestValues.email, comment }
            : { name: guestValues.name, email: guestValues.email },
      });
      const slot = slotsByDate[selectedDate]?.find((option) => option.start === selectedSlot);
      setResult({ meeting, startsAt: slot?.startsAt ?? null });
      setAlert(null);
      setFieldErrors({});
    } catch (error) {
      if (!(error instanceof ApiError)) {
        return;
      }
      if (error.status === 409 || error.status === 422) {
        // ADR-0006: инлайн-сообщение у зоны выбора, введённые Данные гостя
        // сохраняются, список Слотов дня обновляется, фокус — к выбору Слота.
        setAlert(error.status === 409 ? "conflict" : "past");
        setSelectedSlot(null);
        const response = await listSlots(selectedType.id, selectedDate);
        setSlotsByDate((prev) => ({ ...prev, [response.date]: toSlotOptions(response) }));
        slotZoneRef.current?.focus();
      } else if (error.status === 400 && error.errors !== undefined) {
        setFieldErrors(fieldErrorsToRecord<keyof GuestFieldErrors>(error.errors, "guest."));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestart = (): void => {
    setResult(null);
    setSelectedSlot(null);
    setAlert(null);
    if (selectedType !== null && calendarZone !== null) {
      // Новая Встреча уже заняла Слот — занятость дней изменилась
      setDaysLoading(true);
      void refreshDays(selectedType, calendarZone);
    }
  };

  const defaultZone = calendarZone === null ? null : defaultGuestZone(browserZone, calendarZone);
  const guestZone = chosenZone ?? defaultZone;
  const browserZoneUsed = browserZone !== undefined && isSupportedTimeZone(browserZone);
  // Смещение в метках — на момент показанных Слотов: окно в 14 дней может пересечь переход на летнее время
  const labelMoment =
    selectedDate === null ? undefined : slotsByDate[selectedDate]?.[0]?.startsAt.getTime();
  const guestTzLabel = guestZone === null ? null : timeZoneLabel(guestZone, labelMoment);
  const windowDays: DayStripDay[] =
    calendarZone === null
      ? []
      : bookingWindow(calendarZone).map((date, index) => ({
          date,
          isToday: index === 0,
          busy: (slotsByDate[date] ?? []).length === 0,
        }));

  return (
    <section className="flex flex-col gap-6 py-2">
      <div className="flex flex-col items-start gap-3">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">Запись на встречу</h1>
        <p className="max-w-xl text-muted-foreground">
          Выберите Тип встречи, день из Окна записи и свободный Слот — Запись создаётся без
          регистрации.
        </p>
      </div>

      {loadError ? (
        <p role="alert" className="max-w-2xl rounded-xl border border-dashed p-6 text-center">
          Не удалось загрузить календарь — обновите страницу.
        </p>
      ) : result !== null && calendarZone !== null && guestZone !== null ? (
        <ResultPanel
          meeting={result.meeting}
          calendarZone={calendarZone}
          guestZone={guestZone}
          startsAt={result.startsAt}
          onRestart={handleRestart}
        />
      ) : selectedType === null ? (
        <div className="flex max-w-2xl flex-col gap-3">
          <h2 className="font-heading text-lg font-medium">Выберите Тип встречи</h2>
          {typesState.status === "loading" ? (
            <div className="grid gap-3" aria-label="Загружаем Типы встреч">
              {Array.from({ length: 3 }, (_, index) => (
                <div key={index} className="h-20 animate-pulse rounded-xl bg-muted" />
              ))}
            </div>
          ) : (
            <MeetingTypeList types={typesState.types} onSelect={handleSelectType} />
          )}
        </div>
      ) : (
        <div className="grid gap-8 md:grid-cols-[280px_1fr]">
          <Card className="h-fit md:sticky md:top-20">
            <CardHeader>
              <button
                type="button"
                onClick={handleBackToTypes}
                className="text-sm text-muted-foreground outline-none transition-colors hover:text-foreground"
              >
                ← Все Типы встреч
              </button>
              <CardTitle className="text-xl">{selectedType.name}</CardTitle>
              <p className="text-sm text-muted-foreground">{selectedType.description}</p>
            </CardHeader>
            <CardContent className="grid gap-1 text-sm">
              <p>Длительность: {selectedType.durationMinutes} мин</p>
              {guestTzLabel !== null && (
                <p className="text-muted-foreground">Время — {guestTzLabel}</p>
              )}
            </CardContent>
          </Card>
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <h2 className="font-heading text-lg font-medium">Выберите день</h2>
              <DayStrip
                days={windowDays}
                selected={selectedDate}
                loading={daysLoading}
                onSelect={handleSelectDate}
              />
            </div>
            {selectedDate !== null && calendarZone !== null && guestZone !== null && (
              <div
                ref={slotZoneRef}
                tabIndex={-1}
                className="flex flex-col gap-2 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <h2 className="font-heading text-lg font-medium">Выберите время</h2>
                <p className="text-sm text-muted-foreground">
                  {guestZone === calendarZone
                    ? `Пояс календаря: ${timeZoneLabel(calendarZone, labelMoment)} — время показано в Поясе календаря.`
                    : `Время показано в вашем поясе: ${guestTzLabel}. Пояс календаря: ${timeZoneLabel(calendarZone, labelMoment)}.`}
                </p>
                <TimeZonePicker
                  guestZone={guestZone}
                  calendarZone={calendarZone}
                  referenceMoment={labelMoment}
                  isDefault={chosenZone === null}
                  resetLabel={
                    browserZoneUsed ? "Вернуться к поясу браузера" : "Вернуться к поясу календаря"
                  }
                  // Пояс по умолчанию не хранится отдельным выбором — это «не выбирали»
                  onSelect={(zone) => setChosenZone(zone === defaultZone ? null : zone)}
                  onReset={() => setChosenZone(null)}
                />
                <SlotPicker
                  slots={slotsByDate[selectedDate] ?? []}
                  date={selectedDate}
                  guestZone={guestZone}
                  selected={selectedSlot}
                  alert={alert}
                  onSelect={handleSelectSlot}
                />
              </div>
            )}
            {selectedSlot !== null && (
              <div className="flex flex-col gap-2">
                <h2 className="font-heading text-lg font-medium">Подтвердите Запись</h2>
                <GuestForm
                  values={guestValues}
                  errors={fieldErrors}
                  submitting={submitting}
                  onChange={(patch) => {
                    setGuestValues((prev) => ({ ...prev, ...patch }));
                    // Правка поля снимает его ошибку — ошибка живёт до нового ввода
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      for (const key of Object.keys(patch) as Array<keyof GuestFormValues>) {
                        delete next[key];
                      }
                      return next;
                    });
                  }}
                  onSubmit={() => void handleSubmit()}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
