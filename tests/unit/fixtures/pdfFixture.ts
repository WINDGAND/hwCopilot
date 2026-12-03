import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument, StandardFonts } from 'pdf-lib';

export async function makeTextPdf(path: string): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 300]);
  page.drawText('SEARCH_ENGINE_FIXTURE_TEXT', { x: 40, y: 200, size: 16, font });
  const bytes = await doc.save();
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path, bytes);
}

export async function makeScannedPdf(path: string): Promise<void> {
  const canvas = createCanvas(400, 300);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 400, 300);
  ctx.fillStyle = '#000000';
  ctx.font = '28px sans-serif';
  ctx.fillText('SCANNED PAGE', 40, 150);
  const png = canvas.toBuffer('image/png');

  const doc = await PDFDocument.create();
  const image = await doc.embedPng(png);
  const page = doc.addPage([400, 300]);
  page.drawImage(image, { x: 0, y: 0, width: 400, height: 300 });
  const bytes = await doc.save();
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path, bytes);
}
