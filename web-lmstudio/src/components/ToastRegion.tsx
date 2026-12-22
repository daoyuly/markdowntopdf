import { CheckCircle2, Info } from 'lucide-react';
import { useStudio } from '../store';

export function ToastRegion() {
  const { toasts } = useStudio();
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          {toast.tone === 'success' ? <CheckCircle2 size={15} /> : <Info size={15} />}
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
