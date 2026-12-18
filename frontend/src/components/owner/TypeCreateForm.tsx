// Форма создания Типа встречи — поля ADR-0005: название, описание,
// длительность в минутах. Id генерирует сервер (UUIDv7) — в форме его нет.
// Ошибки показываются инлайн у полей; состояние держит экран.

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type TypeFormValues = { name: string; description: string; durationMinutes: string };

export type TypeFieldErrors = Partial<Record<"name" | "description" | "durationMinutes", string>>;

type TypeCreateFormProps = {
  values: TypeFormValues;
  errors: TypeFieldErrors;
  submitting: boolean;
  onChange: (patch: Partial<TypeFormValues>) => void;
  onSubmit: () => void;
};

function inputClass(invalid: boolean): string {
  return cn(
    "h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
    invalid ? "border-destructive" : "border-input",
  );
}

export function TypeCreateForm({
  values,
  errors,
  submitting,
  onChange,
  onSubmit,
}: TypeCreateFormProps) {
  return (
    <form
      className="grid max-w-md gap-4"
      aria-label="Создать Тип встречи"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="grid gap-1.5 text-sm font-medium">
        Название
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
        Описание
        <textarea
          name="description"
          rows={3}
          value={values.description}
          maxLength={500}
          aria-invalid={errors.description === undefined ? undefined : true}
          className={cn(inputClass(errors.description !== undefined), "h-auto py-2")}
          onChange={(event) => onChange({ description: event.target.value })}
        />
        {errors.description !== undefined && (
          <span className="text-xs font-normal text-destructive">{errors.description}</span>
        )}
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        <span className="flex items-baseline justify-between gap-2">
          Длительность
          <span className="text-xs font-normal text-muted-foreground">в минутах, от 5 до 1440</span>
        </span>
        <input
          type="number"
          name="durationMinutes"
          min={5}
          max={1440}
          value={values.durationMinutes}
          aria-invalid={errors.durationMinutes === undefined ? undefined : true}
          className={inputClass(errors.durationMinutes !== undefined)}
          onChange={(event) => onChange({ durationMinutes: event.target.value })}
        />
        {errors.durationMinutes !== undefined && (
          <span className="text-xs font-normal text-destructive">{errors.durationMinutes}</span>
        )}
      </label>
      <Button type="submit" disabled={submitting}>
        {submitting ? "Создаём…" : "Создать Тип встречи"}
      </Button>
    </form>
  );
}
