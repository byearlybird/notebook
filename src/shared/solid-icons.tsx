import { cx } from "class-variance-authority";
import { CircleCheckIcon, CircleXIcon, SquareCheckIcon } from "lucide-react";
import type { LucideProps } from "lucide-react";

/*
 * Lucide draws outlines only. These fill the shape and draw the mark inside it in the page's
 * background color, as filling the whole icon would hide the mark.
 */

export function CircleCheckSolidIcon({ className, ...props }: LucideProps) {
  return (
    <CircleCheckIcon
      {...props}
      className={cx("[&>circle]:fill-current [&>path]:stroke-bg [&>path]:stroke-2", className)}
    />
  );
}

export function CircleXSolidIcon({ className, ...props }: LucideProps) {
  return (
    <CircleXIcon
      {...props}
      className={cx("[&>circle]:fill-current [&>path]:stroke-bg [&>path]:stroke-2", className)}
    />
  );
}

export function SquareCheckSolidIcon({ className, ...props }: LucideProps) {
  return (
    <SquareCheckIcon
      {...props}
      className={cx("[&>rect]:fill-current [&>path]:stroke-bg [&>path]:stroke-2", className)}
    />
  );
}
