import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unknown error',
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('GeoOrigin ErrorBoundary caught error:', error, info);
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isEn =
      typeof document !== 'undefined' && document.documentElement.lang === 'en';

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F6] dark:bg-[#111317] px-4 text-[#16191D] dark:text-[#F8FAFC]">
        <div className="w-full max-w-md rounded-2xl border border-[#E6E2DA] dark:border-[#262B35] bg-white dark:bg-[#191D24] p-6 text-center shadow-sm">
          <h1 className="font-display text-lg font-bold">
            {isEn ? 'Something went wrong' : 'Ein Fehler ist aufgetreten'}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[#6B7280] dark:text-[#9CA3AF]">
            {isEn
              ? 'An unexpected error interrupted this view. Your local game progress and streak are safe.'
              : 'Ein unerwarteter Fehler hat diese Ansicht unterbrochen. Dein lokaler Spielstand und deine Serie sind sicher gespeichert.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-[#F7A94B] px-5 text-sm font-semibold text-[#16191D] hover:bg-[#F59E0B]"
          >
            {isEn ? 'Reload page' : 'Seite neu laden'}
          </button>
        </div>
      </div>
    );
  }
}
