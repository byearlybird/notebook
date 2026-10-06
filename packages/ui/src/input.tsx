import { Input as BaseInput } from "@base-ui/react/input";
import { cx } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

export type InputProps = BaseInput.Props;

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
