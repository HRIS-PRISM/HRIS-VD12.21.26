// Shared unchanged by web printing and the authenticated mobile PDF renderer.
import { DTR_PAGE_MARGIN_MM, DTR_PRINTABLE_WIDTH_MM, DTR_PRINTABLE_HEIGHT_MM } from './dtrFormatHelpers';
export const DTR_PRINT_CSS = `
  /* thead defaults to bold in many browsers — force meta rows normal */
  .dtr-table thead td.dtr-meta-cell,
  .dtr-table thead td.dtr-meta-cell * {
    font-weight: 400 !important;
  }

  @media print {
    @page {
      size: A4 portrait;
      margin: ${DTR_PAGE_MARGIN_MM}mm;
    }

    html,
    body {
      margin: 0 !important;
      padding: 0 !important;
      background: white !important;
    }

    .no-print,
    .MuiDrawer-root,
    .MuiAppBar-root,
    .MuiBackdrop-root,
    header,
    footer {
      display: none !important;
    }

    .dtr-print-area {
      display: block !important;
      width: ${DTR_PRINTABLE_WIDTH_MM}mm !important;
      height: ${DTR_PRINTABLE_HEIGHT_MM}mm !important;
      margin: 0 auto !important;
      padding: 0 !important;
      /* Clip instead of paginating: the scale wrapper already fits one page. */
      overflow: hidden !important;
      background: white !important;
      page-break-inside: avoid !important;
      page-break-after: avoid !important;
    }

    /* Scaled down uniformly by fitDtrToPage() so one A4 sheet always fits. */
    .dtr-print-scale {
      transform-origin: top left !important;
    }

    .dtr-print-area .table-container,
    .dtr-print-area .table-wrapper {
      display: block !important;
      width: auto !important;
      max-width: none !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: visible !important;
      background: white !important;
      box-shadow: none !important;
      border: none !important;
    }

    /*
     * DTRTemplate owns all dimensions, spacing, typography, rows and borders.
     * Do not restyle its descendants here: screen and PDF must remain identical.
     */
    .dtr-print-area .dtr-page {
      margin: 0 !important;
      background: white !important;
      page-break-inside: avoid !important;
    }

    /* Right copy only. Leave table size alone; pull it off the page edge
       so printer margins do not clip U-time. */
    .dtr-print-area .dtr-page > .dtr-sheet:last-child {
      position: relative !important;
      left: -2mm !important;
    }
  }
`;

export const fitDtrToPage = (doc) => {
  fitDtrToPageWithSize(doc, DTR_PRINTABLE_WIDTH_MM, DTR_PRINTABLE_HEIGHT_MM);
};

// Self-contained so the same function can run in the server's PDF browser.
export const fitDtrToPageWithSize = (doc, widthMm, heightMm) => {
 const mmToPx = 96 / 25.4;
 doc.querySelectorAll('.dtr-print-scale').forEach((scaleWrapper) => {
  const page = scaleWrapper?.querySelector('.dtr-page');
  if (!scaleWrapper || !page) return;

  // A stretched flex child can overflow its parent without growing it, so take
  // the tallest of the page box and the individual DTR sheets.
  const sheetHeights = Array.from(page.querySelectorAll('.dtr-sheet')).map(
    (sheet) => Math.max(sheet.scrollHeight, sheet.offsetHeight),
  );
  const contentWidth = Math.max(page.scrollWidth, page.offsetWidth);
  const contentHeight = Math.max(page.scrollHeight, ...sheetHeights);
  if (!contentWidth || !contentHeight) return;

  const scale = Math.min(
    1,
    (widthMm * mmToPx) / contentWidth,
    (heightMm * mmToPx) / contentHeight,
  );

  scaleWrapper.style.width = `${contentWidth}px`;
  scaleWrapper.style.height = `${contentHeight}px`;

  if (scale < 1) {
    // Keep the shrunken DTR centred so any leftover margin is split evenly
    // instead of all collecting on the right edge.
    const offsetX = Math.max(
      0,
      (widthMm * mmToPx - contentWidth * scale) / 2,
    );
    scaleWrapper.style.transform = `translateX(${offsetX}px) scale(${scale})`;
  }
 });
};

