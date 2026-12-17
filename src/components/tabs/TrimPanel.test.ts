// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { it, expect } from 'vitest';
import { useTrimRange } from './TrimPanel';

it('keeps handles and typed times in sync and resets across projects', () => {
  const {result, rerender} = renderHook(id => useTrimRange(100, id, true), {initialProps:'a'});
  act(()=>result.current.handles.move('start', 60.125));
  expect(result.current.start).toBe('1:00.125');
  act(()=>result.current.handles.move('end', 50));
  expect(result.current.b).toBe(61.125);
  act(()=>result.current.setEnd('1:25'));
  expect(result.current.handles.end).toBe(85);
  act(()=>result.current.handles.move('start', 95));
  expect(result.current.a).toBe(84);
  rerender('b');
  expect(result.current.handles).toMatchObject({start:0,end:100});
});
