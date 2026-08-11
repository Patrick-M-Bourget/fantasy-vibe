import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/**
 * Wraps routed page content in AppShell. Without this, an uncaught render
 * error in any one page unmounts the whole React tree -- what actually
 * happened here: a stale/mismatched src/data/players.json crashed
 * CheatSheet's render with no boundary to catch it, leaving a fully blank
 * (just background-colored) screen with no indication anything was wrong.
 */
interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Uncaught render error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="max-w-lg space-y-3">
          <h2 className="text-headline-md leading-headline-md font-headline-md text-destructive">
            Something went wrong rendering this page
          </h2>
          <p className="text-body-sm leading-body-sm text-muted-foreground">
            {this.state.error.message}
          </p>
          <Button variant="outline" size="sm" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
