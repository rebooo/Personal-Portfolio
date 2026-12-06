import { Component, type ReactNode } from 'react';

interface Props {
  fallback: ReactNode;
  children: ReactNode;
  onError?: (error: unknown) => void;
}

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError?.(error);
    if (import.meta.env.DEV) console.warn('[ErrorBoundary]', error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
