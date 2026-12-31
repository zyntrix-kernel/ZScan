import type { Quad, ScanDocument, ScannedPage } from '../types';
import { DEFAULT_ADJUSTMENTS } from '../types';
import { renderProcessedPage } from './perspectiveWarp';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function createInvoiceCanvas(): HTMLCanvasElement {
  const w = 900;
  const h = 1200;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Soft desk background so perspective edge crop is visibly realistic
  const desk = ctx.createLinearGradient(0, 0, w, h);
  desk.addColorStop(0, '#c8cec9');
  desk.addColorStop(1, '#aeb6af');
  ctx.fillStyle = desk;
  ctx.fillRect(0, 0, w, h);

  // Drop shadow under paper sheet
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#fcfdfb';
  drawRoundedRect(ctx, 64, 72, w - 128, h - 144, 4);
  ctx.fill();
  ctx.restore();

  // Subtle lighting gradient across paper
  const shade = ctx.createLinearGradient(64, 72, w - 64, h - 72);
  shade.addColorStop(0, 'rgba(255,255,255,0.25)');
  shade.addColorStop(1, 'rgba(218,224,218,0.28)');
  ctx.fillStyle = shade;
  ctx.fillRect(64, 72, w - 128, h - 144);

  const lx = 124;
  // Header accent mark
  ctx.fillStyle = '#1e5f4b';
  drawRoundedRect(ctx, lx, 140, 44, 44, 10);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('N', lx + 13, 171);

  ctx.fillStyle = '#14201b';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText('Northfield Studio', lx + 60, 166);
  ctx.fillStyle = '#53625b';
  ctx.font = '16px sans-serif';
  ctx.fillText('Design & Architecture · Portland, OR', lx + 60, 189);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#1e5f4b';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('INVOICE', w - 124, 164);
  ctx.fillStyle = '#475550';
  ctx.font = '17px sans-serif';
  ctx.fillText('#INV-2026-0418', w - 124, 192);
  ctx.textAlign = 'left';

  // Hairline rule
  ctx.strokeStyle = '#d3dcd7';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(lx, 234);
  ctx.lineTo(w - 124, 234);
  ctx.stroke();

  // Bill to / dates
  ctx.fillStyle = '#62706a';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('BILLED TO', lx, 286);
  ctx.fillStyle = '#18241f';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Alder & Co. Architecture', lx, 316);
  ctx.font = '17px sans-serif';
  ctx.fillStyle = '#495751';
  ctx.fillText('412 NW Flanders Street', lx, 344);
  ctx.fillText('Portland, OR 97209', lx, 369);

  ctx.fillStyle = '#62706a';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('ISSUED', 540, 286);
  ctx.fillText('DUE DATE', 540, 342);
  ctx.fillStyle = '#18241f';
  ctx.font = '18px sans-serif';
  ctx.fillText('April 18, 2026', 540, 314);
  ctx.fillText('May 18, 2026', 540, 370);

  // Table header
  ctx.fillStyle = '#ecf2ee';
  ctx.fillRect(lx, 428, w - 248, 48);
  ctx.fillStyle = '#2c3d36';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('DESCRIPTION', lx + 18, 458);
  ctx.fillText('QTY', 500, 458);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT', w - 142, 458);
  ctx.textAlign = 'left';

  const items = [
    ['Brand Identity & Wayfinding System', '1', '$2,800.00'],
    ['Print Collateral & PDF Spec Sheets', '3', '$1,050.00'],
    ['Material Finish Board Photography', '1', '$620.00'],
    ['Pre-Press Production Review', '2', '$380.00'],
  ];

  let ry = 516;
  ctx.font = '18px sans-serif';
  items.forEach(([desc, qty, amt]) => {
    ctx.fillStyle = '#18241f';
    ctx.fillText(desc, lx + 18, ry);
    ctx.fillStyle = '#4f5e57';
    ctx.fillText(qty, 510, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#18241f';
    ctx.fillText(amt, w - 142, ry);
    ctx.textAlign = 'left';
    ctx.strokeStyle = '#e5ece8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(lx, ry + 26);
    ctx.lineTo(w - 124, ry + 26);
    ctx.stroke();
    ry += 70;
  });

  // Totals
  const tx = 500;
  ctx.font = '17px sans-serif';
  ctx.fillStyle = '#53625b';
  ctx.fillText('Subtotal', tx, 822);
  ctx.fillText('Tax (0%)', tx, 858);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#18241f';
  ctx.fillText('$4,850.00', w - 142, 822);
  ctx.fillText('$0.00', w - 142, 858);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#1e5f4b';
  drawRoundedRect(ctx, tx - 18, 886, w - 124 - (tx - 18), 64, 12);
  ctx.fill();
  ctx.fillStyle = '#e9f6f0';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('Total Due', tx + 8, 925);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('$4,850.00', w - 146, 927);
  ctx.textAlign = 'left';

  // Footer note
  ctx.fillStyle = '#5e6d66';
  ctx.font = '15px sans-serif';
  ctx.fillText('Thank you for your business. Please reference #INV-2026-0418 on payment.', lx, 1044);
  ctx.fillText('billing@northfield.studio  ·  northfield.studio', lx, 1070);

  return c;
}

function createReceiptCanvas(): HTMLCanvasElement {
  const w = 780;
  const h = 1120;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#b9bfba';
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.16)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#fbfcfa';
  ctx.fillRect(145, 76, w - 290, h - 152);
  ctx.restore();

  const cx = w / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#1b2420';
  ctx.font = 'bold 30px monospace';
  ctx.fillText('CEDAR ROASTERS', cx, 154);
  ctx.font = '18px monospace';
  ctx.fillStyle = '#4f5a55';
  ctx.fillText('88 SE Division Street', cx, 186);
  ctx.fillText('Order #049  ·  09:14 AM', cx, 214);

  ctx.textAlign = 'left';
  ctx.strokeStyle = '#9ea8a3';
  ctx.setLineDash([7, 7]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(182, 248);
  ctx.lineTo(w - 182, 248);
  ctx.stroke();
  ctx.setLineDash([]);

  const lines = [
    ['Flat White (Oat)', '$5.75'],
    ['Cardamom Morning Bun', '$4.90'],
    ['Single Origin Pour Over', '$6.25'],
    ['Ethiopia Beans (250g)', '$19.00'],
  ];
  let y = 308;
  ctx.font = '21px monospace';
  lines.forEach(([label, price]) => {
    ctx.fillStyle = '#1c2621';
    ctx.fillText(label, 184, y);
    ctx.textAlign = 'right';
    ctx.fillText(price, w - 184, y);
    ctx.textAlign = 'left';
    y += 58;
  });

  ctx.strokeStyle = '#9ea8a3';
  ctx.setLineDash([7, 7]);
  ctx.beginPath();
  ctx.moveTo(182, 560);
  ctx.lineTo(w - 182, 560);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = '22px monospace';
  ctx.fillStyle = '#4f5a55';
  ctx.fillText('Subtotal', 184, 616);
  ctx.textAlign = 'right';
  ctx.fillText('$35.90', w - 184, 616);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#4f5a55';
  ctx.fillText('Tip (15%)', 184, 660);
  ctx.textAlign = 'right';
  ctx.fillText('$5.39', w - 184, 660);
  ctx.textAlign = 'left';

  ctx.font = 'bold 28px monospace';
  ctx.fillStyle = '#111815';
  ctx.fillText('TOTAL', 184, 728);
  ctx.textAlign = 'right';
  ctx.fillText('$41.29', w - 184, 728);
  ctx.textAlign = 'center';

  ctx.font = '18px monospace';
  ctx.fillStyle = '#4f5a55';
  ctx.fillText('VISA ···· 4821  APPROVED', cx, 804);

  // Clean barcode graphic
  let bx = 246;
  ctx.fillStyle = '#18221e';
  for (let i = 0; i < 42; i++) {
    const bw = (i * 7 + 3) % 5 === 0 ? 6 : (i % 3 === 0 ? 4 : 2);
    if (i % 2 === 0 || i % 5 === 0) ctx.fillRect(bx, 856, bw, 76);
    bx += bw + 3;
    if (bx > w - 252) break;
  }
  ctx.font = '15px monospace';
  ctx.fillText('0 49201 88412 6', cx, 958);
  ctx.textAlign = 'left';
  return c;
}

function createNotesCanvas(): HTMLCanvasElement {
  const w = 900;
  const h = 1160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#f9faf7';
  ctx.fillRect(0, 0, w, h);

  // Soft ruled lines
  ctx.strokeStyle = '#dde5df';
  ctx.lineWidth = 1.6;
  for (let y = 160; y < h - 90; y += 52) {
    ctx.beginPath();
    ctx.moveTo(76, y);
    ctx.lineTo(w - 76, y);
    ctx.stroke();
  }

  // Margin line
  ctx.strokeStyle = '#c8d6ce';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(132, 80);
  ctx.lineTo(132, h - 80);
  ctx.stroke();

  ctx.fillStyle = '#1a2c24';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('Product Launch Checklist — Q2', 158, 126);

  ctx.font = '22px sans-serif';
  const rows = [
    ['[x]  Finalize Material You color tokens & contrast', true],
    ['[x]  Test camera capture on Android Chrome & Safari', true],
    ['[x]  Verify offline IndexedDB document persistence', true],
    ['[ ]  Record 30-second walk-through for team handoff', false],
    ['[ ]  Generate signed APK via Capacitor & Android Studio', false],
    ['[ ]  Publish PWA manifest & verify Lighthouse audit', false],
  ] as const;

  let ry = 200;
  rows.forEach(([text, done]) => {
    ctx.fillStyle = done ? '#1e5f4b' : '#2b3933';
    ctx.fillText(text, 158, ry);
    ry += 52;
  });

  ry += 52;
  ctx.fillStyle = '#1a2c24';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('Key Notes', 158, ry);
  ry += 52;

  ctx.font = '21px sans-serif';
  ctx.fillStyle = '#36453e';
  const paragraphs = [
    '• Keep primary scan trigger inside thumb reach zone.',
    '• Magic Color filter should remove warm lamp shadows',
    '  while keeping blue pen ink and stamps vivid.',
    '• Offer Print-Ready (A4), Balanced, and Compact PDF',
    '  presets directly inside the Share & Export sheet.',
    '• Remind users that PDFs never leave their device.',
  ];
  paragraphs.forEach((line) => {
    ctx.fillText(line, 158, ry);
    ry += 40;
  });

  // Simple sketch diagram box with generous breathing room below notes
  const boxTop = Math.max(856, ry + 26);
  ctx.strokeStyle = '#1e5f4b';
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, 170, boxTop, 560, 200, 16);
  ctx.stroke();

  const stages = ['Capture', 'Crop', 'Enhance', 'PDF Export'];
  stages.forEach((label, idx) => {
    const sx = 204 + idx * 130;
    const sy = boxTop + 69;
    ctx.fillStyle = '#e5f1eb';
    drawRoundedRect(ctx, sx, sy, 106, 62, 12);
    ctx.fill();
    ctx.strokeStyle = '#1e5f4b';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, sx, sy, 106, 62, 12);
    ctx.stroke();
    ctx.fillStyle = '#163529';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, sx + 53, sy + 36);
    if (idx < stages.length - 1) {
      ctx.beginPath();
      ctx.moveTo(sx + 108, sy + 31);
      ctx.lineTo(sx + 128, sy + 31);
      ctx.stroke();
    }
  });
  ctx.textAlign = 'left';

  return c;
}

async function buildSamplePage(
  id: string,
  canvas: HTMLCanvasElement,
  quad: Quad,
  filter: 'magic' | 'document' | 'original'
): Promise<ScannedPage> {
  const originalDataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const adjustments = { ...DEFAULT_ADJUSTMENTS, filter };
  const rendered = await renderProcessedPage(originalDataUrl, quad, adjustments, {
    maxDimension: 1200,
    jpegQuality: 0.86,
  });
  return {
    id,
    originalDataUrl,
    originalWidth: canvas.width,
    originalHeight: canvas.height,
    quad,
    adjustments,
    processedDataUrl: rendered.dataUrl,
    processedWidth: rendered.width,
    processedHeight: rendered.height,
    createdAt: Date.now(),
  };
}

/** Creates initial deterministic sample documents stored in IndexedDB on first load. */
export async function createSeedDocuments(): Promise<ScanDocument[]> {
  const now = Date.now();
  const invQuad: Quad = [
    { x: 0.071, y: 0.06 },
    { x: 0.929, y: 0.06 },
    { x: 0.929, y: 0.94 },
    { x: 0.071, y: 0.94 },
  ];
  const recQuad: Quad = [
    { x: 0.186, y: 0.068 },
    { x: 0.814, y: 0.068 },
    { x: 0.814, y: 0.932 },
    { x: 0.186, y: 0.932 },
  ];
  const noteQuad: Quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];

  const [invPage, notePage, recPage] = await Promise.all([
    buildSamplePage('seed_page_inv_1', createInvoiceCanvas(), invQuad, 'magic'),
    buildSamplePage('seed_page_note_1', createNotesCanvas(), noteQuad, 'original'),
    buildSamplePage('seed_page_rec_1', createReceiptCanvas(), recQuad, 'document'),
  ]);

  return [
    {
      id: 'seed_doc_invoice',
      title: 'Northfield Studio Invoice',
      category: 'invoices',
      starred: true,
      pages: [invPage],
      createdAt: now - 1000 * 60 * 42,
      updatedAt: now - 1000 * 60 * 42,
    },
    {
      id: 'seed_doc_notes',
      title: 'Q2 Product Launch Notes',
      category: 'notes',
      starred: false,
      pages: [notePage],
      createdAt: now - 1000 * 60 * 60 * 5,
      updatedAt: now - 1000 * 60 * 60 * 5,
    },
    {
      id: 'seed_doc_receipt',
      title: 'Cedar Roasters Receipt',
      category: 'receipts',
      starred: false,
      pages: [recPage],
      createdAt: now - 1000 * 60 * 60 * 26,
      updatedAt: now - 1000 * 60 * 60 * 26,
    },
  ];
}

/** Creates a single fresh sample page for quick desktop testing without a camera. */
export async function createSingleDemoPage(kind: 'invoice' | 'receipt' | 'notes'): Promise<ScannedPage> {
  const id = `demo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  if (kind === 'receipt') {
    return buildSamplePage(
      id,
      createReceiptCanvas(),
      [
        { x: 0.186, y: 0.068 },
        { x: 0.814, y: 0.068 },
        { x: 0.814, y: 0.932 },
        { x: 0.186, y: 0.932 },
      ],
      'document'
    );
  }
  if (kind === 'notes') {
    return buildSamplePage(
      id,
      createNotesCanvas(),
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
      'magic'
    );
  }
  return buildSamplePage(
    id,
    createInvoiceCanvas(),
    [
      { x: 0.071, y: 0.06 },
      { x: 0.929, y: 0.06 },
      { x: 0.929, y: 0.94 },
      { x: 0.071, y: 0.94 },
    ],
    'magic'
  );
}
