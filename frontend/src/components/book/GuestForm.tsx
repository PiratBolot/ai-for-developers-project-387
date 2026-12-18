// Поля Данных гостя (ADR-0003, прототип #21): Имя (обязательно), почта
// (обязательно), Комментарий (необязателен). Кнопка блокируется на время
// полёта запроса (ADR-0006) — двойная отправка не доходит до API.

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type GuestFormValues = { name: string; email: string; comment: string };

export type GuestFieldErrors = Partial<Record<"name" | "email" | "comment", string>>;

type GuestFormProps = {
  values: GuestFormValues;
  errors: GuestFieldErrors;
  submitting: boolean;
  onChange: (patch: Partial<GuestFormValues>) => void;
  onSubmit: () => void;
};

function inputClass(invalid: boolean): string {
  return cn(
    "h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
    invalid ? "border-destructive" : "border-input",
  );
}

export function GuestForm({ values, errors, submitting, onChange, onSubmit }: GuestFormProps) {
  return (
    <form
      className="grid max-w-md gap-4"
      aria-label="Данные гостя"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="grid gap-1.5 text-sm font-medium">
        Имя
        <input
          type="text"
          name="name"
          value={values.name}
          maxLength={100}
          aria-invalid={errors.name === undefined ? undefined : true}
          className={inputClass(errors.name !== undefined)}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        {errors.name !== undefined && (
          <span className="text-xs font-normal text-destructive">{errors.name}</span>
        )}
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Почта
        <input
          type="text"
          inputMode="email"
          name="email"
          value={values.email}
          maxLength={254}
          aria-invalid={errors.email === undefined ? undefined : true}
          className={inputClass(errors.email !== undefined)}
          onChange={(event) => onChange({ email: event.target.value })}
        />
        {errors.email !== undefined && (
          <span className="text-xs font-normal text-destructive">{errors.email}</span>
        )}
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        <span className="flex items-baseline justify-between gap-2">
          Комментарий
          <span className="text-xs font-normal text-muted-foreground">необязательно</span>
        </span>
        <textarea
          rows={4}
          name="comment"
          value={values.comment}
          maxLength={500}
          aria-invalid={errors.comment === undefined ? undefined : true}
          className={cn(inputClass(errors.comment !== undefined), "h-auto py-2")}
          onChange={(event) => onChange({ comment: event.target.value })}
        />
        {errors.comment !== undefined && (
          <span className="text-xs font-normal text-destructive">{errors.comment}</span>
        )}
      </label>
      <Button type="submit" disabled={submitting}>
        {submitting ? "Подтверждаем…" : "Подтвердить Запись"}
      </Button>
    </form>
  );
}
