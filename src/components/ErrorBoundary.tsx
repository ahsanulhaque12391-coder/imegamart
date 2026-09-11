import { Component, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info.componentStack);
  }

  private reloadPage = () => {
    window.location.reload();
  };

  private goHome = () => {
    try {
      sessionStorage.removeItem('imegamart_chunk_recovery_ts');
    } catch {
      // ignore storage errors
    }

    window.location.assign('/');
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="min-h-[60vh] flex items-center justify-center px-4">
          <div className="text-center max-w-md space-y-4">
            <div className="w-16 h-16 mx-auto rounded-full bg-destructive/10 flex items-center justify-center">
              <AlertTriangle className="w-8 h-8 text-destructive" />
            </div>
            <h2 className="text-xl font-heading font-bold">কিছু একটা সমস্যা হয়েছে</h2>
            <p className="text-sm text-muted-foreground">
              দুঃখিত, একটি অপ্রত্যাশিত ত্রুটি ঘটেছে। আবার চেষ্টা করুন।
            </p>
            <div className="flex gap-3 justify-center">
              <Button type="button" variant="outline" onClick={this.reloadPage}>
                <RefreshCw className="w-4 h-4 mr-2" /> রিলোড করুন
              </Button>
              <Button type="button" onClick={this.goHome}>
                <Home className="w-4 h-4 mr-2" /> হোমপেজে যান
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
