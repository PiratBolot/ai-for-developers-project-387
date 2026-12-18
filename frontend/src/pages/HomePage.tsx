import { Link } from "react-router";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const guestSteps = [
  {
    title: "Выберите тип встречи",
    description:
      "Определитесь, какая встреча вам нужна: у каждого типа — своё описание и длительность.",
  },
  {
    title: "Выберите день и слот",
    description: "Календарь показывает окно записи на 14 дней вперёд и только свободные слоты.",
  },
  {
    title: "Подтвердите запись",
    description: "Без регистрации: короткая форма — и встреча появится в календаре владельца.",
  },
];

const ownerPages = [
  {
    to: "/owner/meeting-types",
    title: "Типы встреч",
    description: "Создавайте типы встреч: название, описание и длительность.",
  },
  {
    to: "/owner/availability",
    title: "Доступность",
    description: "Задайте интервалы по дням недели, в которые вы готовы принимать встречи.",
  },
  {
    to: "/owner/meetings",
    title: "Предстоящие встречи",
    description: "Все будущие записи по всем типам встреч одним списком.",
  },
];

export function HomePage() {
  return (
    <>
      <section className="flex flex-col items-center gap-6 py-16 text-center">
        <h1 className="font-heading text-4xl font-semibold tracking-tight sm:text-5xl">
          Календарь звонков
        </h1>
        <p className="max-w-xl text-lg text-muted-foreground">
          Выберите тип встречи, найдите свободное время и запишитесь за минуту — без регистрации.
        </p>
        <Link to="/book" className={cn(buttonVariants({ size: "lg" }))}>
          Записаться на встречу
        </Link>
      </section>

      <section className="py-10">
        <h2 className="font-heading text-2xl font-semibold tracking-tight">Как проходит запись</h2>
        <ol aria-label="Шаги записи" className="mt-6 grid gap-4 sm:grid-cols-3">
          {guestSteps.map((step, index) => (
            <li key={step.title}>
              <Card size="sm">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary">{index + 1}</Badge>
                    <CardTitle>{step.title}</CardTitle>
                  </div>
                  <CardDescription>{step.description}</CardDescription>
                </CardHeader>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section className="py-10">
        <h2 className="font-heading text-2xl font-semibold tracking-tight">Владельцу календаря</h2>
        <p className="mt-2 text-muted-foreground">Разделы для настройки календаря:</p>
        <ul aria-label="Разделы для владельца" className="mt-6 grid gap-4 sm:grid-cols-3">
          {ownerPages.map((page) => (
            <li key={page.to}>
              <Link to={page.to} className="group block h-full">
                <Card size="sm" className="h-full transition-colors group-hover:bg-muted/40">
                  <CardHeader>
                    <CardTitle>{page.title}</CardTitle>
                    <CardDescription>{page.description}</CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
