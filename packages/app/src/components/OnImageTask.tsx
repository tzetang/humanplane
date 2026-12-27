import { cn } from '@cuewise/ui';
import { CheckCircle2 } from 'lucide-react';
import type React from 'react';
import { AnimatedCheckbox } from './AnimatedCheckbox';

export const ON_IMAGE_SHADOW = 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]';

interface OnImageTaskProps {
  next: { text: string; done: boolean } | undefined;
  eyebrow: string;
  emptyText: string;
  footer: string;
  saving: boolean;
  onToggle: () => void;
}

/** Focus view's one task at a time: the first open row, which the next takes over once ticked. */
export function OnImageTask({
  next,
  eyebrow,
  emptyText,
  footer,
  saving,
  onToggle,
}: OnImageTaskProps): React.ReactElement {
  if (next === undefined) {
    return (
      <div className="flex flex-col items-center gap-2 py-8">
        <CheckCircle2 className={cn('w-12 h-12 text-white', ON_IMAGE_SHADOW)} />
        <p className={cn('text-lg font-medium text-white', ON_IMAGE_SHADOW)}>{emptyText}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-1">
      <p
        className={cn(
          'text-xs font-medium uppercase tracking-wider text-white/80',
          ON_IMAGE_SHADOW
        )}
      >
        {eyebrow}
      </p>
      <button
        type="button"
        onClick={onToggle}
        disabled={saving || next.done}
        aria-label={`Mark as complete: ${next.text}`}
        className="flex items-center gap-4 px-4 py-3 rounded-xl transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:cursor-wait"
      >
        <AnimatedCheckbox checked={next.done} size="xl" tone="onImage" />
        <span
          className="text-3xl md:text-4xl text-left font-semibold text-white"
          style={{ textShadow: '0 2px 8px rgba(0,0,0,0.7), 0 4px 16px rgba(0,0,0,0.4)' }}
        >
          {next.text}
        </span>
      </button>
      <p className={cn('text-sm text-white/70', ON_IMAGE_SHADOW)}>{footer}</p>
    </div>
  );
}
