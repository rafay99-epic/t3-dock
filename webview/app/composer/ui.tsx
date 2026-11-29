// Small stand-ins for the T3 web ui/* pieces the composer uses (Button, Kbd, CheckboxMark, the
// base-ui popup shell). Class strings are copied from T3's components/ui files.
import { useEffect, useEffectEvent, useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import { cn } from "../lib/cn.ts";

// ui/button.tsx buttonVariants: the base plus the variants and sizes the composer uses.
const BUTTON_BASE =
  "[--control-icon-color:currentColor] [&_svg]:-mx-0.5 relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[var(--control-radius)] border font-medium text-base outline-none transition-[box-shadow,scale] [&:active:not([aria-haspopup])]:scale-[0.97] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--control-radius)-1px)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 sm:text-sm [&_svg:not([class*='text-'])]:text-[var(--control-icon-color)] [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

const BUTTON_VARIANTS = {
  ghost:
    "[--control-icon-color:var(--contrast-muted-foreground)] border-transparent text-foreground data-pressed:bg-accent [:hover,[data-pressed]]:bg-accent",
  "ghost-muted":
    "[--control-icon-color:currentColor] border-transparent text-muted-foreground data-pressed:bg-accent [:hover,[data-pressed]]:bg-accent [:hover,[data-pressed]]:text-foreground",
  "media-close":
    "[--control-icon-color:currentColor] border-transparent bg-black/65 text-white shadow-sm ring-1 ring-white/20 [:hover,[data-pressed]]:bg-black/80 focus-visible:ring-white",
  outline:
    "[--control-icon-color:var(--contrast-muted-foreground)] border-input bg-popover not-dark:bg-clip-padding text-foreground shadow-xs/5 dark:bg-input/32 [:disabled,:active,[data-pressed]]:shadow-none [:hover,[data-pressed]]:bg-accent/50 dark:[:hover,[data-pressed]]:bg-input/64",
  overlay: "border-transparent bg-black/70 text-white/65 [:hover,[data-pressed]]:bg-black/90",
} as const;

const BUTTON_SIZES = {
  "icon-xs":
    "size-7 sm:size-6 [&_svg:not([class*='size-'])]:size-4 sm:[&_svg:not([class*='size-'])]:size-3.5",
  "icon-sm": "size-8 sm:size-7",
  xs: "h-7 gap-1 px-[calc(--spacing(2)-1px)] text-sm sm:h-6 sm:text-xs [&_svg:not([class*='size-'])]:size-4 sm:[&_svg:not([class*='size-'])]:size-3.5",
  sm: "h-8 gap-1.5 px-[calc(--spacing(2.5)-1px)] sm:h-7",
} as const;

export function buttonClassName(
  variant: keyof typeof BUTTON_VARIANTS,
  size: keyof typeof BUTTON_SIZES,
  className?: string,
): string {
  return cn(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className);
}

export function Button({
  variant,
  size,
  className,
  ...props
}: ComponentProps<"button"> & { variant: keyof typeof BUTTON_VARIANTS; size: keyof typeof BUTTON_SIZES }) {
  return <button type="button" data-slot="button" className={buttonClassName(variant, size, className)} {...props} />;
}

// ui/kbd.tsx
export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "pointer-events-none inline-flex h-5 min-w-5 select-none items-center justify-center gap-1 rounded bg-foreground/[0.07] px-1 font-medium font-sans text-muted-foreground text-xs [&_svg:not([class*='size-'])]:size-3",
        className,
      )}
      {...props}
    />
  );
}

// ui/checkbox.tsx CheckboxMark, contrast variant.
export function CheckboxMark({ checked }: { checked: boolean }) {
  const state = checked ? { "data-checked": "" } : { "data-unchecked": "" };
  return (
    <span
      aria-hidden
      data-slot="checkbox"
      {...state}
      className="relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-[.25rem] border border-foreground/55 bg-background not-dark:bg-clip-padding shadow-xs/5 sm:size-4 dark:not-data-checked:bg-input/32 [[data-checked]]:shadow-none"
    >
      <span
        {...state}
        className="-inset-px absolute flex items-center justify-center rounded-[.25rem] text-primary-foreground data-unchecked:hidden data-checked:bg-primary"
      >
        <svg className="size-3.5 text-current sm:size-3" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" viewBox="0 0 24 24">
          <path d="M5.252 12.7 10.2 18.63 18.748 5.37" />
        </svg>
      </span>
    </span>
  );
}

/**
 * The base-ui popup shell (ui/menu.tsx MenuPopup, ui/popover.tsx PopoverPopup): T3's dropdown-glass
 * card, anchored to the `relative` parent. Closes on Escape and on a press outside `anchorRef`.
 */
export function Popup({
  open,
  onClose,
  anchorRef,
  side = "top",
  align = "start",
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  side?: "top" | "bottom";
  align?: "start" | "end" | "center";
  className?: string;
  children: ReactNode;
}) {
  const popupRef = useRef<HTMLDivElement>(null);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popupRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, anchorRef]);
  if (!open) return null;
  return (
    <div
      ref={popupRef}
      data-slot="popover-popup"
      className={cn(
        "dropdown-glass absolute z-[130] flex max-w-[calc(100vw-2rem)] rounded-lg text-popover-foreground shadow-[0_16px_40px_-18px_rgb(0_0_0/55%)] outline-none dark:shadow-[0_18px_44px_-18px_rgb(0_0_0/80%)]",
        side === "top" ? "bottom-full mb-2" : "top-full mt-2",
        align === "start" ? "left-0" : align === "end" ? "right-0" : "left-1/2 -translate-x-1/2",
        className,
      )}
    >
      {children}
    </div>
  );
}

// ui/menu.tsx MenuItem / group label classes, for plain menus built on Popup.
export const MENU_ITEM =
  "[&>svg]:-mx-0.5 flex min-h-8 w-full cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1 text-left text-base text-foreground outline-none hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-64 sm:min-h-7 sm:text-sm [&>svg]:pointer-events-none [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-4 [&>svg:not([class*='text-'])]:text-muted-foreground";
export const MENU_LABEL = "px-2 py-1.5 font-medium text-muted-foreground text-xs";
