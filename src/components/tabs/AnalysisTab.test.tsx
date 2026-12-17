// @vitest-environment jsdom
import { render, fireEvent, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { AnalysisTab } from './AnalysisTab';

it('filters by section, jumps to its start and accepts only visible moments', () => {
  const seek = vi.fn(), remove = vi.fn();
  render(<AnalysisTab sections={[{label:'Intro',start:0,end:10},{label:'Verse',start:10,end:30}]}
    stagedCandidates={[8,10].map(t=>({id:String(t),timestampSeconds:t,band:'full',energyScore:1,
      suggestedLabel:'Kick '+t,suggestedCategory:'Hit',suggestedFadeIn:0,suggestedDelay:0}))}
    onSongChart={vi.fn()} analysisMessage="" analysisSensitivity={0.5} bpm={130} isAnalyzingStems={false}
    handleReanalyzeStems={vi.fn()} playbackBlob={{current:undefined}} stems={[]}
    removeCandidates={remove} seekPlayheadTo={seek} setActiveTab={vi.fn()}
    setAnalysisSensitivity={vi.fn()} setMarkers={vi.fn()} timeSignature={{beats:4,unit:4}}/>);
  expect(screen.queryByText('Accents')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Add chart'}));
  expect(screen.getByRole('region',{name:'Song chart'}).closest('aside')).not.toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Hide chart'}));
  expect(screen.getAllByRole('button',{name:/^Loop /})).toHaveLength(2);
  const drums = screen.getAllByText('Drums');
  expect(drums).toHaveLength(2);
  expect(drums[0].style.color).toBe('rgb(196, 154, 108)');
  expect(drums[0].closest('.moment-info')?.querySelector('strong')?.textContent).toBe('Kick 8');
  expect(screen.getAllByText('Verse')).toHaveLength(2);
  expect(screen.getByRole('button',{name:'Loop preview Kick 8'}).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:/Verse/}));
  expect(seek).toHaveBeenCalledWith(10,true);
  expect(screen.queryByText('Kick 8')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:/Accept shown/}));
  expect(remove).toHaveBeenCalledWith(new Set(['10']),'accepted');
});
