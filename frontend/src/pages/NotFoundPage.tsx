import { Link } from "react-router";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function NotFoundPage() {
  return (
    <section className="flex flex-col items-center gap-4 py-24 text-center">
      <h1 className="font-heading text-3xl font-semibold tracking-tight">Страница не найдена</h1>
      <p className="max-w-xl text-muted-foreground">
        Похоже, такой страницы нет или она переехала.
      </p>
      <Link to="/" className={cn(buttonVariants())}>
        На главную
      </Link>
    </section>
  );
}
