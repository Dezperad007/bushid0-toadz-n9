"use client"

import React from "react"

interface ErrorBoundaryState {
  hasError: boolean
  error?: Error
}

interface ErrorBoundaryProps {
  children: React.ReactNode
  fallback?: React.ComponentType<{ error?: Error; resetError: () => void }>
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("ErrorBoundary caught an error:", error, errorInfo)
  }

  resetError = () => {
    this.setState({ hasError: false, error: undefined })
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        const FallbackComponent = this.props.fallback
        return <FallbackComponent error={this.state.error} resetError={this.resetError} />
      }

      return (
        <div className="min-h-screen bg-black flex justify-center items-center p-4">
          <div className="bg-[#001F3F] border-2 border-red-500 rounded-lg p-6 text-white text-center max-w-md w-full">
            <h2 className="text-xl font-bold mb-4 text-red-400">🚫 Something went wrong</h2>
            <p className="text-sm text-gray-300 mb-4">
              The app encountered an unexpected error. This might be due to a network issue or temporary problem.
            </p>
            {this.state.error && (
              <details className="text-xs text-gray-400 mb-4">
                <summary className="cursor-pointer">Error Details</summary>
                <pre className="mt-2 text-left overflow-auto max-h-32">{this.state.error.message}</pre>
              </details>
            )}
            <button
              onClick={this.resetError}
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded transition-colors"
            >
              Try Again
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
