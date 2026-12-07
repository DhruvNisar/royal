import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FirestoreErrorInfo } from '../../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isFirestoreError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isFirestoreError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error?.message || 'An unexpected error occurred.';
    let isFirestoreError = false;

    try {
      const parsed = JSON.parse(message) as Partial<FirestoreErrorInfo>;
      if (parsed && parsed.operationType && parsed.error) {
        isFirestoreError = true;
        message = `Cloud sync encountered a permission or network issue during ${parsed.operationType}${
          parsed.path ? ` (${parsed.path})` : ''
        }.`;
      }
    } catch {
      // Standard non-JSON runtime error
    }

    return {
      hasError: true,
      errorMessage: message,
      isFirestoreError,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('ROYAL ACE ErrorBoundary caught error:', error, errorInfo);
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '', isFirestoreError: false });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#08090d] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#12141c] border border-amber-500/40 rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-amber-400" />
            </div>

            <div className="space-y-2">
              <h1 className="font-serif font-black text-xl text-slate-100">
                {this.state.isFirestoreError ? 'Cloud Connection Interrupted' : 'Something Went Wrong'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                {this.state.errorMessage}
              </p>
            </div>

            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-serif font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-transform active:scale-95"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reload Royal Ace</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
