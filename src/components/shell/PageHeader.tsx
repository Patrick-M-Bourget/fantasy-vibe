import type { ReactNode } from "react";

/**
 * The title/description/spacing skeleton every page (and LibraryView) was
 * hand-rolling identically -- see DESIGN.md's Spacing section for the
 * `title-gap`/`header-gap`/`section-gap` roles this renders with.
 */
export function PageHeader({
  title,
  action,
  description,
  children,
}: {
  title: string;
  /** e.g. a `DraftStatusPill` next to the title. */
  action?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between header-gap">
        <h1 className="text-display-lg leading-display-lg font-display-lg">{title}</h1>
        {action}
      </div>
      {description && (
        <p className="title-gap text-body-sm leading-body-sm text-muted-foreground">
          {description}
        </p>
      )}
      <div className="section-gap">{children}</div>
    </div>
  );
}
