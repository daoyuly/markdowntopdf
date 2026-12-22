import { Component, type ReactNode } from 'react'

interface LazyLoadBoundaryProps {
  children: ReactNode
  fallback: ReactNode
  /** Changing this value clears a previous failure (for example when the user retries). */
  resetKey?: string | number
}

interface LazyLoadBoundaryState {
  failed: boolean
}

/**
 * Small error boundary for lazy route/chunk load failures. The sheet editor
 * is intentionally not precached, so an offline visitor who has never opened
 * a sheet can hit a rejected dynamic import instead of a React render.
 */
class LazyLoadBoundary extends Component<LazyLoadBoundaryProps, LazyLoadBoundaryState> {
  state: LazyLoadBoundaryState = { failed: false }

  static getDerivedStateFromError(): LazyLoadBoundaryState {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error('A lazy view failed to load:', error)
  }

  componentDidUpdate(previous: LazyLoadBoundaryProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false })
    }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export default LazyLoadBoundary
