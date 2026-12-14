import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { Check } from 'lucide-react';
import { ActiveTab } from '../activeTab';
import { WORKFLOW_STEPS, WorkflowStepId, stepForTab } from './workflowSteps';

export type StepState = 'done' | 'current' | 'todo' | 'attention';

export interface StepSummary {
  state: Exclude<StepState, 'current'>;
  /** Short status under the step name, e.g. "3 stems" or "Ready". */
  hint: string;
}

export interface StepBarProps {
  activeTab: ActiveTab;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  summaries: Record<WorkflowStepId, StepSummary>;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/** The four-step workflow (Import, Analyze, Review & edit, Export). Keys 1 to 4 switch steps. */
export function StepBar({ activeTab, setActiveTab, summaries }: StepBarProps) {
  const current = stepForTab(activeTab);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTypingTarget(e.target)) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      const step = WORKFLOW_STEPS.find((s) => String(s.number) === e.key);
      if (!step) return;
      e.preventDefault();
      setActiveTab(step.views[0].tab);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setActiveTab]);

  return (
    <nav className="step-bar" aria-label="Workflow">
      <ol role="tablist" aria-label="Workflow steps">
        {WORKFLOW_STEPS.map((step) => {
          const isCurrent = step.id === current.id;
          const summary = summaries[step.id];
          const state: StepState = isCurrent ? 'current' : summary.state;
          return (
            <li key={step.id}>
              <button
                type="button"
                role="tab"
                aria-selected={isCurrent}
                aria-keyshortcuts={String(step.number)}
                className={`step-btn step-${state}`}
                title={`${step.label} (${step.number})`}
                onClick={() => setActiveTab(isCurrent ? activeTab : step.views[0].tab)}
              >
                <span className="step-index" aria-hidden="true">
                  {summary.state === 'done' && !isCurrent ? <Check size={12} strokeWidth={3} /> : step.number}
                </span>
                <span className="step-text">
                  <span className="step-label">{step.label}</span>
                  <span className="step-hint">{summary.hint}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export interface StepViewTabsProps {
  activeTab: ActiveTab;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  counts?: Partial<Record<ActiveTab, number>>;
}

/** Views inside the current step; hidden when the step has only one. */
export function StepViewTabs({ activeTab, setActiveTab, counts = {} }: StepViewTabsProps) {
  const step = stepForTab(activeTab);
  return (
    <div className="step-view-header">
      <h2 className="step-view-title">
        <span className="step-view-number" aria-hidden="true">{step.number}</span>
        {step.label}
      </h2>
      {step.views.length > 1 && (
        <div className="view-tabs" role="tablist" aria-label={`${step.label} views`}>
          {step.views.map((view) => (
            <button
              key={view.tab}
              type="button"
              role="tab"
              aria-selected={activeTab === view.tab}
              className={`view-tab ${activeTab === view.tab ? 'active' : ''}`}
              onClick={() => setActiveTab(view.tab)}
            >
              {view.label}
              {counts[view.tab] !== undefined && <span className="tab-count">{counts[view.tab]}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
