import { Link, NavLink, Outlet } from "react-router";

import { cn } from "@/lib/utils";

const navItems = [
  { to: "/", label: "Главная", end: true },
  { to: "/book", label: "Записаться" },
  { to: "/owner/meeting-types", label: "Типы встреч" },
  { to: "/owner/availability", label: "Доступность" },
  { to: "/owner/meetings", label: "Предстоящие встречи" },
];

export function SiteLayout() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-4">
          <Link
            to="/"
            className="font-heading text-base font-semibold text-foreground transition-colors hover:text-primary"
          >
            Календарь звонков
          </Link>
          <nav aria-label="Основная навигация">
            <ul className="flex flex-wrap items-center gap-1">
              {navItems.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        "inline-flex h-8 items-center rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                        isActive && "bg-muted text-foreground",
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
        <Outlet />
      </main>
      <footer className="border-t">
        <div className="mx-auto w-full max-w-5xl px-4 py-4 text-sm text-muted-foreground">
          Учебный проект · Календарь звонков
        </div>
      </footer>
    </div>
  );
}
