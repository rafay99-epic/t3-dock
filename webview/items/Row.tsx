// One-line transcript row: icon, label, right-aligned meta, optional caret. Clickable rows render
// as a <button> so they are keyboard reachable.

import type { ReactNode } from "react";
import { Icon } from "../icons.tsx";

interface RowProps {
  readonly icon: ReactNode;
  readonly children: ReactNode;
  readonly meta?: ReactNode;
  /** `true`/`false` shows an expand caret; omit for a link-style caret when clickable. */
  readonly expanded?: boolean;
  readonly onClick?: () => void;
  readonly className?: string;
}

export function Row({ icon, children, meta, expanded, onClick, className }: RowProps) {
  const body = (
    <>
      {icon}
      <span className="row-label">{children}</span>
      {meta !== undefined && <span className="row-meta">{meta}</span>}
      {onClick && <Icon name={expanded ? "caret-down" : "caret-right"} className="row-caret" />}
    </>
  );
  const classes = className ? `row ${className}` : "row";
  if (!onClick) return <div className={classes}>{body}</div>;
  return (
    <button type="button" className={`${classes} row-button`} onClick={onClick} {...(expanded === undefined ? {} : { "aria-expanded": expanded })}>
      {body}
    </button>
  );
}
