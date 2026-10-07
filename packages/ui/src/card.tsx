import { cva, cx } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

const cardVariants = cva(
  "flex flex-col overflow-hidden rounded-content border border-border text-text",
  {
    variants: {
      elevation: {
        flat: "bg-surface",
        raised: "bg-surface-hover shadow-xl",
      },
    },
    defaultVariants: {
      elevation: "flat",
    },
  },
);

export interface CardProps
  extends ComponentPropsWithRef<"div">, VariantProps<typeof cardVariants> {}

/**
 * A bounded group of related content. `raised` is for a card that floats over
 * other content or is meant to be picked up -- most cards are `flat`.
 */
export function Card({ className, elevation, ...props }: CardProps) {
  return <div {...props} className={cardVariants({ elevation, className })} />;
}

export type CardImageProps = ComponentPropsWithRef<"div">;

/** A media frame at the top of the card; an `img` inside fills and crops to it. */
export function CardImage({ className, ...props }: CardImageProps) {
  return (
    <div
      {...props}
      className={cx(
        "aspect-[16/10] overflow-hidden bg-surface-hover [&>img]:block [&>img]:size-full [&>img]:object-cover",
        className,
      )}
    />
  );
}

export type CardHeaderProps = ComponentPropsWithRef<"div">;

export function CardHeader({ className, ...props }: CardHeaderProps) {
  return <div {...props} className={cx("flex flex-col gap-1 px-5 pt-5", className)} />;
}

export type CardTitleProps = ComponentPropsWithRef<"h3">;

export function CardTitle({ className, ...props }: CardTitleProps) {
  return <h3 {...props} className={cx("font-display text-subhead text-text", className)} />;
}

export type CardContentProps = ComponentPropsWithRef<"div">;

export function CardContent({ className, ...props }: CardContentProps) {
  return <div {...props} className={cx("px-5 pt-3 pb-5 text-body text-text-muted", className)} />;
}
