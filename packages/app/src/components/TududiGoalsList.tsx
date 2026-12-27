import {
  DEFAULT_TUDUDI_SCOPE,
  type GoalViewMode,
  getRelativeDateLabel,
  logger,
  type TududiTask,
  tasksInScope,
} from '@cuewise/shared';
import { cn } from '@cuewise/ui';
import { Plus } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useOnReconnect } from '../hooks/useOnReconnect';
import { useStaleRefresh } from '../hooks/useStaleRefresh';
import { useTicking } from '../hooks/useTicking';
import { useTududiStore } from '../stores/tududi-store';
import type { TududiHost } from '../tududi/tududi-host';
import { AnimatedCheckbox } from './AnimatedCheckbox';
import { OnImageTask } from './OnImageTask';
import { TududiStatus } from './TududiStatus';

const STALE_MS = 5 * 60_000;
const EMPTY_TEXT = 'Nothing left for today.';

function TududiRow({
  task,
  saving,
  compact,
  onToggle,
}: {
  task: TududiTask;
  saving: boolean;
  compact: boolean;
  onToggle: () => void;
}) {
  const isFinal = task.done && task.recurring;
  const label = isFinal
    ? `Done until its next date: ${task.text}`
    : `${task.done ? 'Mark as incomplete' : 'Mark as complete'}: ${task.text}`;
  return (
    <li className={cn('flex items-center gap-3 rounded-xl px-3', compact ? 'py-1' : 'py-2')}>
      <button
        type="button"
        onClick={onToggle}
        disabled={saving || isFinal}
        aria-label={label}
        title={isFinal ? 'Moved to its next date in Tududi' : undefined}
        className="flex-shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-60"
      >
        <AnimatedCheckbox checked={task.done} size={compact ? 'sm' : 'md'} />
      </button>
      <span
        className={cn(
          'min-w-0 flex-1 break-words text-sm',
          task.done ? 'text-tertiary line-through' : 'text-primary'
        )}
      >
        {task.text}
      </span>
      {!task.done && task.scope === 'overdue' && task.dueDate !== null && (
        <span className="flex-none text-xs text-tertiary">
          {getRelativeDateLabel(task.dueDate)}
        </span>
      )}
    </li>
  );
}

/** The text stays put until Tududi has the task, so a failed add loses nothing. */
function TududiQuickAdd({
  host,
  onImage,
  autoFocus,
  focusRequest,
  onAdded,
  onDismiss,
}: {
  host: TududiHost;
  onImage: boolean;
  autoFocus: boolean;
  focusRequest: number;
  onAdded: () => void;
  onDismiss: () => void;
}) {
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const handledRequest = useRef(autoFocus ? -1 : focusRequest);

  useEffect(() => {
    if (focusRequest !== handledRequest.current) {
      handledRequest.current = focusRequest;
      inputRef.current?.focus();
    }
  }, [focusRequest]);

  const submit = async () => {
    if (text.trim() === '' || adding) {
      return;
    }
    setAdding(true);
    const added = await useTududiStore.getState().addTask(host, text);
    setAdding(false);
    if (added) {
      setText('');
      onAdded();
    }
  };

  return (
    <form
      className="flex w-full gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit().catch((error: unknown) => logger.error('Could not add a Tududi task', error));
      }}
    >
      <input
        ref={inputRef}
        type="text"
        value={text}
        readOnly={adding}
        maxLength={200}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            onDismiss();
          }
        }}
        placeholder="Add a task to Tududi…"
        aria-label="Add a task to Tududi"
        className={cn(
          'min-w-0 flex-1 rounded-xl border border-border px-3 py-2 text-sm text-primary placeholder:text-tertiary transition-colors focus:border-primary-400 focus:outline-none',
          onImage ? 'bg-surface/80 backdrop-blur-sm' : 'bg-surface-variant/50'
        )}
      />
      <button
        type="submit"
        disabled={text.trim() === '' || adding}
        className="flex items-center gap-1.5 rounded-xl border border-border bg-surface-variant/70 px-3.5 py-2 text-sm font-medium text-primary transition-all hover:bg-surface-variant disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus className="h-4 w-4" />
        <span>{adding ? 'Adding…' : 'Add'}</span>
      </button>
    </form>
  );
}

interface TududiGoalsListProps {
  host: TududiHost;
  variant: GoalViewMode;
  addRequest: number;
  showAddInput: boolean;
  onCloseAddInput: () => void;
  onOpenSettings: () => void;
}

export const TududiGoalsList: React.FC<TududiGoalsListProps> = ({
  host,
  variant,
  addRequest,
  showAddInput,
  onCloseAddInput,
  onOpenSettings,
}) => {
  const compact = variant === 'compact';
  const onImage = variant === 'focus';
  const allTasks = useTududiStore((state) => state.tasks);
  const scope = useTududiStore((state) => state.config?.todayScope ?? DEFAULT_TUDUDI_SCOPE);
  const fetchedAt = useTududiStore((state) => state.fetchedAt);
  const saving = useTududiStore((state) => state.saving);
  const [showCompleted, setShowCompleted] = useState(false);
  const ticking = useTicking();

  const refresh = () => useTududiStore.getState().refresh(host);
  useStaleRefresh(fetchedAt, STALE_MS, refresh);
  useOnReconnect(refresh);

  const tasks = tasksInScope(allTasks, scope);
  const open = tasks.filter((task) => !task.done || ticking.has(task.uid));
  const done = tasks.filter((task) => task.done && !ticking.has(task.uid));
  const toggle = (task: TududiTask) => () => {
    if (!task.done) {
      ticking.hold(task.uid);
    }
    useTududiStore
      .getState()
      .setDone(host, task.uid, !task.done)
      .catch((error: unknown) => logger.error('Could not save a Tududi task', error));
  };

  const status = <TududiStatus onOpenSettings={onOpenSettings} onImage={onImage} />;
  if (fetchedAt === null) {
    return <div className={cn('flex justify-center', !onImage && 'py-6')}>{status}</div>;
  }

  const quickAdd = showAddInput && (
    <TududiQuickAdd
      host={host}
      onImage={onImage}
      autoFocus={variant !== 'full' && open.length > 0}
      focusRequest={addRequest}
      onAdded={variant === 'full' ? () => undefined : onCloseAddInput}
      onDismiss={onCloseAddInput}
    />
  );

  if (onImage) {
    const next = open[0];
    return (
      <div className="flex flex-col items-center gap-2">
        <OnImageTask
          next={next}
          eyebrow="Next in Tududi"
          emptyText={EMPTY_TEXT}
          footer={`${open.length} open today`}
          saving={next !== undefined && saving.has(next.uid)}
          onToggle={next === undefined ? () => undefined : toggle(next)}
        />
        {quickAdd}
        {status}
      </div>
    );
  }

  const rows = (items: TududiTask[]) => (
    <ul className={cn('space-y-0.5 overflow-y-auto', compact ? 'max-h-40' : 'max-h-60')}>
      {items.map((task) => (
        <TududiRow
          key={task.uid}
          task={task}
          saving={saving.has(task.uid)}
          compact={compact}
          onToggle={toggle(task)}
        />
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-2">
      {open.length > 0 ? (
        rows(open)
      ) : (
        <p className="py-4 text-center text-sm text-secondary">{EMPTY_TEXT}</p>
      )}
      {quickAdd}
      {done.length > 0 && (
        <button
          type="button"
          onClick={() => setShowCompleted((shown) => !shown)}
          aria-expanded={showCompleted}
          className="self-start px-3 text-xs font-medium text-secondary transition-colors hover:text-primary"
        >
          {showCompleted ? 'Hide completed' : `Show completed (${done.length})`}
        </button>
      )}
      {showCompleted && rows(done)}
      {status}
    </div>
  );
};
