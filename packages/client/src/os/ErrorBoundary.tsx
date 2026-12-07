import { Component, type ErrorInfo, type ReactNode } from 'react';

/** One per window: an app crash shows a message in its window, never takes down COS-9. */
export class ErrorBoundary extends Component<{ name: string; children: ReactNode }, { error: Error | null; attempt: number }> {
  state = { error: null as Error | null, attempt: 0 };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[COS-9] ${this.props.name} crashed`, error, info.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="cos-crash" role="alert">
          <p>{this.props.name} stopped unexpectedly. COS-9 is still running.</p>
          <pre>{this.state.error.message}</pre>
          <button className="cos-btn" onClick={() => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))}>Restart app</button>
        </div>
      );
    }
    return <div key={this.state.attempt} style={{ height: '100%' }}>{this.props.children}</div>;
  }
}
