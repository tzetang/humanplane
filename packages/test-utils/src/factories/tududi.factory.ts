import type { TududiConfig, TududiTask } from '@cuewise/shared';
import { Factory } from 'fishery';

export const tududiTaskFactory = Factory.define<TududiTask>(({ sequence }) => ({
  uid: `task${String(sequence).padStart(11, '0')}`,
  text: `Task ${sequence}`,
  done: false,
  recurring: false,
  dueDate: null,
  scope: 'today',
  openStatus: 6,
}));

export const tududiConfigFactory = Factory.define<TududiConfig>(() => ({
  baseUrl: 'https://tududi.example.com',
  apiKey: 'tt_test',
  enabled: true,
  todayScope: 'overdue',
}));
