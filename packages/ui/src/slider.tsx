import { Slider as BaseSlider } from "@base-ui/react/slider";
import { cx } from "class-variance-authority";

export interface SliderProps extends Omit<
  BaseSlider.Root.Props<number>,
  "className" | "min" | "max" | "step"
> {
  min: number;
  max: number;
  /** The whole steps to aim for, shaded on the track, such as `[6, 7]` */
  target?: readonly [number, number];
  /** Names the thumb for assistive tech; give this or `aria-labelledby` */
  "aria-label"?: string;
  /** The id of a visible label for the thumb */
  "aria-labelledby"?: string;
  /** What assistive tech reads for a value, such as its wording on a scale */
  getAriaValueText?: (value: number) => string;
  className?: string;
}

/**
 * A rating on a short scale of whole steps, such as 1 to 10, with every step
 * numbered under the track and an optional target shaded behind it. It is for
 * picking one of a few levels by feel; a precise or long range wants a field.
 */
export function Slider({
  min,
  max,
  target,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  getAriaValueText,
  className,
  ...props
}: SliderProps) {
  const steps = Array.from({ length: max - min + 1 }, (_, index) => min + index);
  // The thumb's centre travels the whole control (`thumbAlignment` center), so a
  // step sits at the same percentage on the track, the band and the numbers.
  const percent = (value: number) => ((value - min) / (max - min)) * 100;

  return (
    <BaseSlider.Root
      {...props}
      min={min}
      max={max}
      step={1}
      // Half a thumb each side, so the thumb at either end stays on screen
      className={cx("flex flex-col gap-1 px-3", className)}
    >
      <BaseSlider.Control className="relative flex h-9 touch-none items-center select-none">
        {target && (
          <span
            aria-hidden="true"
            className="absolute inset-y-2.5 rounded-detail bg-accent-border"
            // Reaches half a thumb past each end step, so both thumbs sit inside it
            style={{
              left: `calc(${percent(target[0])}% - 0.75rem)`,
              width: `calc(${percent(target[1]) - percent(target[0])}% + 1.5rem)`,
            }}
          />
        )}
        <BaseSlider.Track className="relative h-1 w-full rounded-control bg-border-strong">
          <BaseSlider.Thumb
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            getAriaValueText={
              getAriaValueText ? (_formatted, value) => getAriaValueText(value) : undefined
            }
            className="size-6 rounded-control border-3 border-surface bg-action shadow-float outline-none transition-[scale] duration-150 ease-spring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-dragging:scale-110 motion-reduce:transition-none"
          />
        </BaseSlider.Track>
      </BaseSlider.Control>
      <div aria-hidden="true" className="relative h-4 text-micro text-text-muted tabular-nums">
        {steps.map((step) => (
          <span
            key={step}
            className="absolute -translate-x-1/2"
            style={{ left: `${percent(step)}%` }}
          >
            {step}
          </span>
        ))}
      </div>
    </BaseSlider.Root>
  );
}
