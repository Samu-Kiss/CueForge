// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StepBar, StepViewTabs, type StepSummary } from '../StepBar';
import type { ActiveTab } from '../../activeTab';
import type { WorkflowStepId } from '../workflowSteps';

const summaries: Record<WorkflowStepId, StepSummary> = {
  import: { state: 'done', hint: '2 stems' },
  analyze: { state: 'attention', hint: '4 to review' },
  review: { state: 'done', hint: '9 cues' },
  export: { state: 'todo', hint: 'Ready' },
};

function Harness({ initial = 'markers' as ActiveTab }) {
  const [tab, setTab] = useState<ActiveTab>(initial);
  return (
    <>
      <StepBar activeTab={tab} setActiveTab={setTab} summaries={summaries} />
      <StepViewTabs activeTab={tab} setActiveTab={setTab} />
      <input aria-label="Cue name" />
      <output data-testid="tab">{tab}</output>
    </>
  );
}

const steps = () => screen.getByRole('tablist', { name: 'Workflow steps' });

afterEach(cleanup);

describe('StepBar', () => {
  it('marks the step that holds the active view as current', () => {
    render(<Harness initial="sequence-preview" />);
    expect(screen.getByRole('tab', { name: /^Review & edit/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Sequence' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens the first view of a step when it is clicked', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('tab', { name: /^Export/ }));
    expect(screen.getByTestId('tab')).toHaveTextContent('validation-export');
    // A single-view step shows no view tabs.
    expect(screen.queryByRole('tablist', { name: /views$/ })).not.toBeInTheDocument();
  });

  it('switches steps with keys 1 to 4 but not while typing', () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: '1' });
    expect(screen.getByTestId('tab')).toHaveTextContent('stems');
    fireEvent.keyDown(screen.getByLabelText('Cue name'), { key: '4' });
    expect(screen.getByTestId('tab')).toHaveTextContent('stems');
    fireEvent.keyDown(window, { key: '2' });
    expect(screen.getByTestId('tab')).toHaveTextContent('candidate-shelf');
  });

  it('shows each step status hint', () => {
    render(<Harness />);
    expect(steps()).toHaveTextContent('4 to review');
    expect(steps()).toHaveTextContent('9 cues');
  });
});
