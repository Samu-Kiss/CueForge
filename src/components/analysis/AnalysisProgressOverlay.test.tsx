// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AnalysisProgressOverlay, type AnalysisRunState } from './AnalysisProgressOverlay';

afterEach(cleanup);

it('shows only measured values and clears the server label on fallback', () => {
  const startedAt = Date.now();
  const overlay = (status: AnalysisRunState['status']) =>
    <AnalysisProgressOverlay run={{ startedAt, status }} onCancel={() => {}} />;
  const { rerender } = render(overlay({ phase: 'downloading', loaded: 1200, total: 0 }));
  const value = () => screen.getByRole('progressbar').getAttribute('aria-valuenow');
  expect(value()).toBeNull();
  const base = { phase: 'analyzing', stage: 'sections', server: 'NVIDIA T500', fraction: 0.42 } as const;
  rerender(overlay({ ...base, localPhase: 'separating' }));
  expect(value()).toBe('42');
  rerender(overlay({ ...base, localPhase: 'structure' }));
  expect(value()).toBeNull();
  rerender(overlay({ ...base, localPhase: 'fallback' }));
  expect(screen.getByRole('status').textContent).not.toContain('T500');
});
