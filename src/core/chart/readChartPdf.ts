// Reads a chord chart PDF in the browser. pdf.js loads on first use only.

import { parseChartPages, type ParsedChart, type ChartTextItem } from './chartParser';

export async function readChartPdf(file: Blob): Promise<ParsedChart> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const pages: { items: ChartTextItem[]; width: number }[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items = content.items
        .filter((item): item is typeof item & { str: string; transform: number[] } => 'str' in item)
        .map((item) => ({ str: item.str, x: item.transform[4], y: item.transform[5] }));
      pages.push({ items, width: page.view[2] - page.view[0] });
    }
    return parseChartPages(pages);
  } finally {
    void doc.loadingTask.destroy();
  }
}
