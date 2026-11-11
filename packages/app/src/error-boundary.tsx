import { Component } from "react";
import type { ReactNode } from "react";

type ErrorBoundaryProps = {
  /** Shown in place of `children` once one of them has thrown while rendering. */
  fallback: ReactNode;
  children: ReactNode;
};

/**
 * Shows `fallback` after a render under it throws, mostly a read that
 * `useLiveQuery` throws. React logs every error a boundary catches, so this
 * only shows it. It stays failed until it unmounts; give it a `key` that
 * changes with the screen to start over on the next one.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
