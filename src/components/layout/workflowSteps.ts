import { ActiveTab } from '../activeTab';

export type WorkflowStepId = 'import' | 'analyze' | 'review' | 'export';

export interface WorkflowView {
  tab: ActiveTab;
  label: string;
}

export interface WorkflowStep {
  id: WorkflowStepId;
  number: number;
  label: string;
  /** Views inside the step. The first one opens when the step is chosen. */
  views: WorkflowView[];
}

export const WORKFLOW_STEPS: WorkflowStep[] = [
  { id: 'import', number: 1, label: 'Import', views: [{ tab: 'stems', label: 'Tracks & mixer' }] },
  { id: 'analyze', number: 2, label: 'Analyze', views: [{ tab: 'candidate-shelf', label: 'Analysis' }] },
  {
    id: 'review',
    number: 3,
    label: 'Review & edit',
    views: [
      { tab: 'markers', label: 'Cues' },
      { tab: 'beat-grid', label: 'Beat grid' },
      { tab: 'sequence-preview', label: 'Sequence' },
    ],
  },
  { id: 'export', number: 4, label: 'Export', views: [{ tab: 'validation-export', label: 'Export' }] },
];

export function stepForTab(tab: ActiveTab): WorkflowStep {
  return WORKFLOW_STEPS.find((step) => step.views.some((view) => view.tab === tab)) ?? WORKFLOW_STEPS[2];
}
