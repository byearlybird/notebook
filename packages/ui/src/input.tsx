import { Button as BaseButton } from "@base-ui/react/button";
import { Input as BaseInput } from "@base-ui/react/input";
import { cva, cx } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

export interface InputProps extends Omit<BaseInput.Props, "className"> {
  className?: string;
}

export function Input({ className, ref, ...props }: InputProps) {
  return (
    <BaseInput
      {...props}
      ref={ref}
      data-slot="input"
      className={cx(
        "min-h-10 w-full min-w-0 rounded-control border border-border bg-surface-hover px-4 text-body text-text caret-accent transition-colors duration-150 ease-in-out outline-none placeholder:text-text-disabled hover:not-data-disabled:border-border-strong focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-invalid:border-danger data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-fill-disabled data-disabled:text-text-disabled data-invalid:border-danger motion-reduce:transition-none",
        className,
      )}
    />
  );
}

export type InputGroupProps = ComponentPropsWithRef<"div">;

/**
 * Wraps an `Input` together with adornments so the whole assembly reads as one
 * control: the group owns the border, radius, and focus ring, and strips the
 * same chrome off the input it contains rather than letting the two compound.
 */
export function InputGroup({ children, className, ...props }: InputGroupProps) {
  return (
    <div
      {...props}
      data-slot="input-group"
      className={cx(
        "flex min-h-10 w-full min-w-0 items-center overflow-hidden rounded-control border border-border bg-surface-hover text-body text-text transition-colors duration-150 ease-in-out focus-within:border-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus-ring hover:not-has-[[data-slot=input][data-disabled]]:border-border-strong has-[[data-slot=input][aria-invalid=true]]:border-danger has-[[data-slot=input][data-disabled]]:cursor-not-allowed has-[[data-slot=input][data-disabled]]:bg-fill-disabled has-[[data-slot=input][data-disabled]]:text-text-disabled has-[[data-slot=input][data-invalid]]:border-danger motion-reduce:transition-none",
        // Child specificity prevents nested input chrome from compounding.
        "*:data-[slot=input]:min-w-0 *:data-[slot=input]:flex-1 *:data-[slot=input]:rounded-none [&>[data-slot=icon]+[data-slot=input]]:ps-2 *:data-[slot=input]:border-0 *:data-[slot=input]:bg-transparent *:data-[slot=input]:outline-0 *:data-[slot=input]:transition-none *:data-[slot=input]:focus-visible:outline-0 [&>[data-slot=input][data-disabled]]:bg-transparent",
        className,
      )}
    >
      {children}
    </div>
  );
}

export type InputIconProps = ComponentPropsWithRef<"span">;

/**
 * Decoration only -- it is inert and hidden from assistive tech, so the input
 * still needs its own label. Sized in `em` to track the group's text size.
 */
export function InputIcon({ children, className, ...props }: InputIconProps) {
  return (
    <span
      {...props}
      aria-hidden="true"
      data-slot="icon"
      className={cx(
        "pointer-events-none ms-4 inline-flex size-[1em] flex-none items-center justify-center leading-none text-current [&>svg]:size-full",
        className,
      )}
    >
      {children}
    </span>
  );
}

const inputActionVariants = cva(
  "me-1 inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-control px-2 font-display text-label font-medium transition-colors duration-150 outline-none disabled:cursor-not-allowed motion-reduce:transition-none [&>svg]:size-4",
  {
    variants: {
      intent: {
        ghost:
          "text-text-muted hover:bg-surface hover:text-text focus-visible:bg-surface focus-visible:text-text disabled:text-text-disabled disabled:hover:bg-transparent",
        primary:
          "bg-action px-4 text-on-fill hover:bg-action-hover focus-visible:bg-action-hover disabled:bg-fill-disabled disabled:text-text-disabled",
      },
    },
    defaultVariants: {
      intent: "ghost",
    },
  },
);

export interface InputActionProps
  extends Omit<BaseButton.Props, "className">, VariantProps<typeof inputActionVariants> {
  className?: string;
}

/**
 * A button that sits inside an `InputGroup`, after the input: a clear, a
 * submit, a disclosure chevron. The group already draws the focus ring for
 * anything focused inside it, so the action marks focus with its fill instead
 * of a second ring the group's clipping would cut off.
 */
export function InputAction({ className, intent, type = "button", ...props }: InputActionProps) {
  return (
    <BaseButton
      {...props}
      type={type}
      data-slot="action"
      className={inputActionVariants({ intent, className })}
    />
  );
}

export interface TextareaProps extends Omit<BaseInput.Props, "className" | "render"> {
  className?: string;
  rows?: number;
}

/**
 * The multi-line counterpart to `Input`, with the same border, fill, and
 * states. It stands alone -- `InputGroup` adornments assume a single line.
 */
export function Textarea({ className, rows = 4, ...props }: TextareaProps) {
  return (
    <BaseInput
      {...props}
      data-slot="textarea"
      render={<textarea rows={rows} />}
      className={cx(
        // A pill radius would balloon on a tall box. 3xl is more than half of
        // min-h-10, so the browser clamps it and a single row still reads as
        // the same shape as `Input`.
        "block min-h-10 w-full min-w-0 resize-y rounded-3xl border border-border bg-surface-hover px-4 py-2 text-body text-text caret-accent transition-colors duration-150 ease-in-out outline-none placeholder:text-text-disabled hover:not-data-disabled:border-border-strong focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-invalid:border-danger data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-fill-disabled data-disabled:text-text-disabled data-invalid:border-danger motion-reduce:transition-none",
        className,
      )}
    />
  );
}
