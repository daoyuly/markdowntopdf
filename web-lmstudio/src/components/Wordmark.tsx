export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`wordmark ${compact ? 'wordmark-compact' : ''}`} aria-label="web-lmstudio">
      web-lmstudio<span className="wordmark-dot">.</span>
    </span>
  );
}
