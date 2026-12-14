import React, { useEffect, useState } from 'react';

export function useCanvasResize(ref: React.RefObject<HTMLCanvasElement>) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(() => setRevision((value) => value + 1));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref.current]);
  return revision;
}
