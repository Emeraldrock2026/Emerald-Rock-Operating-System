import type { ReactNode } from "react";

export function PageHeader({ title, description, status, actions, breadcrumb, wrapActions = false }: {
  title: string;
  description?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: ReactNode;
  wrapActions?: boolean;
}) {
  return (
    <header className="mb-6">
      {breadcrumb ? <nav aria-label="Breadcrumb" className="mb-1.5 text-sm text-muted-foreground">{breadcrumb}</nav> : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="min-w-0 break-words font-display text-[1.75rem] font-bold leading-tight tracking-tight text-foreground sm:text-4xl">{title}</h1>
          {status ? <div className="flex flex-wrap items-center gap-1.5">{status}</div> : null}
        </div>
        {actions ? <div className={`flex max-w-full flex-wrap items-center gap-2 [&>a]:h-11 [&>a]:px-5 [&>a]:text-[15px] [&>button]:h-11 [&>button]:px-5 [&>button]:text-[15px] ${wrapActions ? "w-full min-w-0" : "shrink-0"}`}>{actions}</div> : null}
      </div>
      {description ? <p className="mt-1.5 text-[15px] text-muted-foreground">{description}</p> : null}
    </header>
  );
}
