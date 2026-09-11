import { forwardRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

interface BackButtonProps {
  label?: string;
  className?: string;
  /** Fallback path if no history */
  fallback?: string;
}

const BackButton = forwardRef<HTMLButtonElement, BackButtonProps>(
  ({ label, className = '', fallback = '/' }, ref) => {
    const navigate = useNavigate();

    const handleBack = () => {
      if (window.history.length > 2) {
        navigate(-1);
      } else {
        navigate(fallback);
      }
    };

    return (
      <button
        ref={ref}
        onClick={handleBack}
        className={`inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors active:scale-95 ${className}`}
        aria-label="পেছনে যান"
      >
        <ArrowLeft className="w-4 h-4" />
        {label && <span>{label}</span>}
      </button>
    );
  }
);

BackButton.displayName = 'BackButton';

export default BackButton;
