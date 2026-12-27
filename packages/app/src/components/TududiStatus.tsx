import { formatClockTime, isToday } from '@cuewise/shared';
import { cn } from '@cuewise/ui';
import type React from 'react';
import { useSettingsStore } from '../stores/settings-store';
import { useTududiStore } from '../stores/tududi-store';
import { isFixedInSettings, TUDUDI_PROBLEMS } from '../tududi/tududi-copy';

const UNSAVED = {
  tick: "That tick didn't reach Tududi. Check the list and try again.",
  add: "That task didn't reach Tududi. Check the list and try again.",
} as const;

function clock(date: Date, timeFormat: '12h' | '24h'): string {
  const { time, period } = formatClockTime(date, timeFormat);
  return period === '' ? time : `${time} ${period}`;
}

interface TududiStatusProps {
  onOpenSettings: () => void;
  onImage: boolean;
  /** The list above is the user's own goals, standing in for Tududi's. */
  fellBack?: boolean;
}

/** One quiet line under the list: a dot, and words for whatever the sync is doing. */
export function TududiStatus({
  onOpenSettings,
  onImage,
  fellBack = false,
}: TududiStatusProps): React.ReactElement {
  const sync = useTududiStore((state) => state.sync);
  const fetchedAt = useTududiStore((state) => state.fetchedAt);
  const unsaved = useTududiStore((state) => state.unsaved);
  const timeFormat = useSettingsStore((state) => state.settings.timeFormat);

  let text = 'Synced with Tududi';
  let dot = 'bg-success';
  if (sync.status === 'checking') {
    text = 'Checking Tududi…';
    dot = 'bg-current opacity-50';
  } else if (sync.status === 'failed') {
    dot = 'bg-warning';
    text = TUDUDI_PROBLEMS[sync.problem];
    if (fellBack) {
      text += ' · showing your own goals';
    } else if (fetchedAt !== null) {
      const read = new Date(fetchedAt);
      const when = isToday(fetchedAt)
        ? clock(read, timeFormat)
        : read.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      text += ` · tasks from ${when}`;
    }
  }
  if (unsaved !== null) {
    text = UNSAVED[unsaved];
    dot = 'bg-warning';
  }

  return (
    <div
      className={cn(
        'mt-2 flex items-center gap-1.5 px-3 text-xs',
        onImage ? 'photo-chip text-photo-secondary rounded-full py-1' : 'text-secondary'
      )}
    >
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 flex-none rounded-full', dot)} />
      <span role="status">{text}</span>
      {sync.status === 'failed' && isFixedInSettings(sync.problem) && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex-none underline underline-offset-2 hover:text-primary"
        >
          Settings
        </button>
      )}
    </div>
  );
}
