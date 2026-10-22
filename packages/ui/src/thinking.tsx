import { cx } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";

export type ThinkingProps = ComponentPropsWithRef<"span">;

/**
 * Shows that an answer is being worked out: a pen coil bent into a ring that
 * draws itself, rests, and lifts from its tail. For doing something --
 * searching, reading, writing -- use `Working`. Pass a label as children
 * ("Planning your week"); without children, screen readers hear "Thinking".
 *
 * The mark is one line of text tall, so it matches whatever text sits beside it.
 */
export function Thinking({ children, className, ...props }: ThinkingProps) {
  return (
    <span
      role="status"
      {...props}
      className={cx("inline-flex items-center gap-2 text-text-muted", className)}
    >
      <svg
        aria-hidden="true"
        viewBox="2.9 2 43 43"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-[1lh] shrink-0 text-accent"
      >
        {/* `animate-thinking` moves the dash offset from 100 to -100, so it relies
            on the path measuring 100 and a dash and gap of 100 each. */}
        <path
          pathLength={100}
          strokeDasharray="100 100"
          className="animate-thinking motion-reduce:animate-pulse"
          d="M18 10.7C18.5 10.1 19.7 7.7 21 6.8C22.4 5.8 24.6 5.1 26.4 5C28.2 5 30.5 5.6 32 6.5C33.6 7.4 35.1 9.1 35.8 10.6C36.6 12.1 36.8 14.1 36.7 15.5C36.5 16.9 35.7 18.3 34.9 19.1C34.2 19.9 32.9 20.3 32.1 20.3C31.4 20.2 30.5 19.6 30.2 19.1C30 18.5 30 17.5 30.5 16.8C30.9 16.2 31.9 15.4 33 15.2C34.1 15 35.6 15.1 36.9 15.6C38.1 16.2 39.6 17.3 40.4 18.6C41.3 19.9 42 21.8 42.1 23.5C42.2 25.2 41.8 27.3 41 28.8C40.2 30.2 38.8 31.7 37.4 32.5C36.1 33.2 34.2 33.5 32.9 33.4C31.6 33.2 30.3 32.4 29.6 31.6C28.9 30.8 28.7 29.5 28.9 28.7C29.2 27.9 30.1 27 30.9 26.8C31.8 26.6 33.3 26.9 34.2 27.6C35.1 28.3 36.1 29.7 36.4 31.1C36.7 32.5 36.6 34.5 35.9 36.1C35.3 37.6 34 39.3 32.5 40.3C31.1 41.3 29.1 42 27.4 42.1C25.7 42.2 23.7 41.7 22.3 41C21 40.3 19.8 39 19.1 37.9C18.5 36.8 18.3 35.3 18.4 34.4C18.5 33.4 19.2 32.5 19.8 32.1C20.4 31.6 21.3 31.6 21.9 31.9C22.4 32.3 23 33.1 23 34C23 34.8 22.7 36.1 21.9 37C21.1 37.8 19.7 38.8 18.2 39.1C16.8 39.4 14.8 39.4 13.2 38.7C11.6 38.1 9.7 36.9 8.6 35.4C7.5 33.9 6.7 31.8 6.6 30C6.4 28.2 6.9 26.1 7.7 24.7C8.5 23.3 9.9 22 11.2 21.5C12.4 20.9 14 20.9 14.9 21.2C15.9 21.5 16.7 22.5 17 23.3C17.2 24 16.9 25.2 16.3 25.7C15.7 26.3 14.4 26.8 13.4 26.6C12.3 26.5 10.9 25.9 10 24.9C9.1 23.9 8.2 22.4 7.9 20.9C7.6 19.3 7.8 17.4 8.4 15.9C8.9 14.3 10.1 12.7 11.4 11.7C12.6 10.6 14.4 9.9 15.9 9.7C17.4 9.4 19.1 9.8 20.3 10.3C21.5 10.8 22.5 12 23 12.9C23.4 13.8 23.4 15 23.1 15.8C22.8 16.5 21.8 17.1 21.1 17.1C20.3 17.2 19.2 16.7 18.6 15.9C18 15.1 17.5 13.6 17.7 12.3C17.8 11 18.5 9.2 19.6 8.1C20.7 6.9 22.6 5.7 24.3 5.3C26.1 4.9 28.4 5 30.1 5.6C31.9 6.2 33.8 8.1 34.8 8.9C35.7 9.7 35.6 10.2 35.8 10.5"
        />
      </svg>
      {children ?? <span className="sr-only">Thinking</span>}
    </span>
  );
}
