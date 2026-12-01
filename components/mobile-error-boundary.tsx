"use client"

import React from "react"

interface Props {
  children: React.ReactNode
}

interface State {
  hasError: boolean
  error?: Error
}

export class MobileErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Mobile Error Boundary caught an error:", error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-black flex justify-center items-center p-4">
          <div className="bg-[#001F3F] border-2 border-red-500 rounded-lg p-6 text-white text-center max-w-md w-full">
            <div className="mb-4">
              <div className="text-4xl mb-4">🚨</div>
              <div className="text-lg font-semibold mb-2">Oops! Something went wrong</div>
              <div className="text-sm text-gray-400 mb-4">
                The app encountered an error. Please try refreshing the page.
              </div>
            </div>

            <button
              onClick={() => window.location.reload()}
              className="w-full bg-[#3B82F6] hover:bg-[#3B82F6]/85 text-white py-2 px-4 rounded transition-colors duration-200"
            >
              Refresh Page
            </button>

            {this.state.error && (
              <details className="mt-4 text-xs text-left">
                <summary className="cursor-pointer text-gray-400 hover:text-white">Error Details</summary>
                <pre className="mt-2 p-2 bg-gray-900 rounded text-red-400 overflow-auto max-h-32">
                  {this.state.error.message}
                </pre>
              </details>
            )}
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
