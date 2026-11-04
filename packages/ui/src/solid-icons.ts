import { createLucideIcon } from "lucide-react";

/*
 * Lucide is stroke only. These stand in for a solid style where an icon's
 * filled form marks a state: done, cancelled, urgent. They are drawn on
 * Lucide's grid, so they line up with the icons they replace. A mark inside a
 * solid shape is cut out of it (evenodd), so it shows whatever is behind the
 * icon rather than a colour that only matches one background. Filled paths
 * set `stroke: "none"`, since Lucide strokes everything inside its svg.
 *
 * A shape with no mark inside, such as a sparkle or a funnel, needs none of
 * this: the Lucide icon takes `fill="currentColor"`.
 */

const CIRCLE = "M12 1A11 11 0 1 1 12 23A11 11 0 1 1 12 1Z";

/** `CircleCheckIcon`, solid. */
export const CircleCheckSolidIcon = createLucideIcon("circle-check-solid", [
  [
    "path",
    {
      d: `${CIRCLE}M8.293 12.707L10.293 14.707A1 1 0 0 0 11.707 14.707L15.707 10.707A1 1 0 0 1 14.293 9.293L11 12.586L9.707 11.293A1 1 0 0 1 8.293 12.707Z`,
      fill: "currentColor",
      fillRule: "evenodd",
      stroke: "none",
      key: "0",
    },
  ],
]);

/** `CircleXIcon`, solid. */
export const CircleXSolidIcon = createLucideIcon("circle-x-solid", [
  [
    "path",
    {
      d: `${CIRCLE}M12 13.414L14.293 15.707A1 1 0 0 0 15.707 14.293L13.414 12L15.707 9.707A1 1 0 0 0 14.293 8.293L12 10.586L9.707 8.293A1 1 0 0 0 8.293 9.707L10.586 12L8.293 14.293A1 1 0 0 0 9.707 15.707Z`,
      fill: "currentColor",
      fillRule: "evenodd",
      stroke: "none",
      key: "0",
    },
  ],
]);

const TRIANGLE = "M21.73 18l-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z";

/** `TriangleAlertIcon`, solid: its outline stroke keeps it the stroke version's size. */
export const TriangleAlertSolidIcon = createLucideIcon("triangle-alert-solid", [
  [
    "path",
    {
      d: `${TRIANGLE}M11 9a1 1 0 0 1 2 0v4a1 1 0 0 1-2 0ZM13 17a1 1 0 1 1-2 0a1 1 0 1 1 2 0Z`,
      fill: "currentColor",
      fillRule: "evenodd",
      stroke: "none",
      key: "0",
    },
  ],
  ["path", { d: TRIANGLE, key: "1" }],
]);

/**
 * A ring with its left half filled. Lucide has none, and its `Contrast` is a
 * different shape.
 */
export const CircleHalfIcon = createLucideIcon("circle-half", [
  ["circle", { cx: "12", cy: "12", r: "10", key: "0" }],
  ["path", { d: "M12 2a10 10 0 0 0 0 20Z", fill: "currentColor", key: "1" }],
]);
