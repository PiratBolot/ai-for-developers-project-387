import { Link } from "react-router";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type StubPageProps = {
  title: string;
  description: string;
};

export function StubPage({ title, description }: StubPageProps) {
  return (
    <section className="flex flex-col items-start gap-4 py-10">
      <Badge variant="secondary">Раздел в разработке</Badge>
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="max-w-xl text-muted-foreground">{description}</p>
      <Link to="/" className={cn(buttonVariants({ variant: "outline" }))}>
        На главную
      </Link>
    </section>
  );
}
