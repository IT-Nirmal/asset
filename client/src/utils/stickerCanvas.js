import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import {
  buildCompactAssetQrText,
  buildSingleAssetQrText,
  buildUserAssetsOnlyQrText,
  getUserAssignedAssetsForAsset,
} from './inventoryQr';

export const toSafeFileName = (value) =>
  String(value || 'asset').replace(/[^a-zA-Z0-9_-]/g, '_');

const drawRoundedRect = (ctx, x, y, w, h, r) => {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
};

const fitText = (ctx, text, maxWidth) => {
  const str = String(text || '');
  if (!str || maxWidth <= 0) return '';
  if (ctx.measureText(str).width <= maxWidth) return str;
  let trimmed = str;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
};

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });

export const getStickerAssetFields = (asset) => {
  const assetTag = asset?.assetNo || asset?.assetTag || 'NO-TAG';
  const serialNo = asset?.sr || asset?.serialNumber || 'N/A';
  const modelName =
    [asset?.make, asset?.model].filter(Boolean).join(' ') ||
    asset?.model ||
    asset?.assetName ||
    asset?.deviceType ||
    asset?.category ||
    'Hardware Asset';
  const department =
    asset?.department ||
    asset?.dept ||
    (asset?.currentAssignment && asset.currentAssignment.department) ||
    '';
  const custodian =
    asset?.userName ||
    (asset?.currentAssignment && asset.currentAssignment.employeeName) ||
    '';
  return { assetTag, serialNo, modelName, department, custodian };
};

export const buildQrPayloadForAsset = (asset, allAssets = [], qrMode = 'compact') => {
  if (!asset) return '';
  const { custodian } = getStickerAssetFields(asset);
  const userAssignedAssets = getUserAssignedAssetsForAsset(asset, allAssets);
  if (qrMode === 'user_assets' && userAssignedAssets.length > 0 && custodian && custodian !== 'Unassigned') {
    return buildUserAssetsOnlyQrText({
      userName: custodian,
      empCode: asset?.empCode || asset?.currentAssignment?.empCode || '',
      assets: userAssignedAssets,
    }).text;
  }
  return qrMode === 'full'
    ? buildSingleAssetQrText(asset, allAssets)
    : buildCompactAssetQrText(asset, allAssets);
};

/**
 * Renders a complete physical IT Asset sticker (border, header, barcode/QR, metadata, footer)
 * onto a high-DPI HTML5 canvas (default 3x = ~288 DPI crisp print output).
 */
export async function renderStickerToCanvas({
  asset,
  allAssets = [],
  codeType = 'barcode', // 'barcode' | 'qr'
  barcodeSource = 'tag', // 'tag' | 'sn'
  qrMode = 'compact', // 'compact' | 'full' | 'user_assets'
  labelSize = 'standard', // 'standard' | 'wide' | 'mini' | 'custom'
  width = 310,
  height = 150,
  qrSize = 82,
  scale = 3,
}) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  const isMini = labelSize === 'mini' || height <= 115;
  const isWide = labelSize === 'wide' || height >= 180;
  const padX = isMini ? 8 : 12;
  const padY = isMini ? 5 : 8;
  const innerW = width - padX * 2;

  const { assetTag, serialNo, modelName, department, custodian } = getStickerAssetFields(asset);
  const barcodeValue = barcodeSource === 'sn' && serialNo !== 'N/A' ? serialNo : assetTag;

  // White card background + crisp dark border
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  drawRoundedRect(ctx, 1, 1, width - 2, height - 2, 6);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  // Header
  const headerBottomY = padY + (isMini ? 13 : 16);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `900 ${isMini ? 9.5 : 11}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText('VITROMED HEALTHCARE', padX, padY + (isMini ? 6 : 7.5));

  ctx.textAlign = 'right';
  ctx.font = `800 ${isMini ? 7.5 : 8.5}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillStyle = '#0284c7';
  ctx.fillText('IT ASSET', width - padX, padY + (isMini ? 6 : 7.5));

  ctx.beginPath();
  ctx.moveTo(padX, headerBottomY);
  ctx.lineTo(width - padX, headerBottomY);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  // Footer
  const footerTopY = height - padY - (isMini ? 10 : 12);
  ctx.beginPath();
  ctx.moveTo(padX, footerTopY);
  ctx.lineTo(width - padX, footerTopY);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${isMini ? 7.2 : 8.4}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillStyle = '#64748b';
  ctx.fillText('ISSUED BY VITROMED HEALTHCARE • DO NOT REMOVE', width / 2, footerTopY + (isMini ? 6 : 7));

  // Body area bounds
  const bodyTop = headerBottomY + 4;
  const bodyBottom = footerTopY - 4;
  const bodyH = Math.max(20, bodyBottom - bodyTop);

  if (codeType === 'barcode') {
    const metaLineH = isMini ? 14 : 17;
    const wideExtraH = isWide ? 28 : 0;
    const maxBarcodeH = Math.max(24, bodyH - metaLineH - wideExtraH - 4);

    // Render crisp high-DPI barcode offscreen
    const bcCanvas = document.createElement('canvas');
    JsBarcode(bcCanvas, barcodeValue, {
      format: 'CODE128',
      width: isMini ? 2.4 : isWide ? 3.2 : 2.8,
      height: Math.round(maxBarcodeH * 1.65),
      displayValue: true,
      font: 'monospace',
      fontSize: isMini ? 16 : isWide ? 20 : 18,
      textMargin: 7,
      margin: 6,
      lineColor: '#000000',
      background: '#ffffff',
    });

    const bcAspect = bcCanvas.width / Math.max(1, bcCanvas.height);
    let drawH = maxBarcodeH;
    let drawW = drawH * bcAspect;
    if (drawW > innerW) {
      drawW = innerW;
      drawH = drawW / bcAspect;
    }
    const drawX = (width - drawW) / 2;
    const drawY = bodyTop + (maxBarcodeH - drawH) / 2;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bcCanvas, drawX, drawY, drawW, drawH);
    ctx.imageSmoothingEnabled = true;

    // Dashed divider above metadata line
    const metaY = bodyTop + maxBarcodeH + 3;
    ctx.save();
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(padX, metaY);
    ctx.lineTo(width - padX, metaY);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();

    const metaTextY = metaY + (isMini ? 7 : 9);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `700 ${isMini ? 8 : 9.5}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#334155';
    ctx.fillText(fitText(ctx, `S/N: ${serialNo}`, innerW * 0.6), padX, metaTextY);

    ctx.textAlign = 'right';
    ctx.font = `600 ${isMini ? 8 : 9.5}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = '#334155';
    ctx.fillText(fitText(ctx, department || custodian || modelName, innerW * 0.38), width - padX, metaTextY);

    if (isWide) {
      const colW = innerW / 2 - 4;
      ctx.textAlign = 'left';
      ctx.font = '600 9px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#475569';
      ctx.fillText(fitText(ctx, `Model: ${modelName}`, colW), padX, metaTextY + 13);
      ctx.fillText(fitText(ctx, `Custodian: ${custodian || 'Unassigned'}`, colW), padX + innerW / 2 + 2, metaTextY + 13);
      ctx.fillText(fitText(ctx, `Facility: ${asset?.plant || 'Vitromed'}`, colW), padX, metaTextY + 24);
      ctx.fillText(fitText(ctx, `Status: ${asset?.status || 'Active'}`, colW), padX + innerW / 2 + 2, metaTextY + 24);
    }
  } else {
    // 2D QR Code layout
    const wideFooterH = isWide ? 18 : 0;
    const contentH = bodyH - wideFooterH;
    const maxQr = Math.min(qrSize, contentH - 12, width * 0.56);
    const qrBoxSize = Math.max(60, Math.floor(maxQr));
    const qrX = width - padX - qrBoxSize;
    const qrY = bodyTop + Math.max(0, (contentH - qrBoxSize - 12) / 2);

    const qrPayload = buildQrPayloadForAsset(asset, allAssets, qrMode);
    let dataUrl = '';
    try {
      dataUrl = await QRCode.toDataURL(qrPayload, {
        scale: 10,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#ffffff' },
      });
    } catch {
      dataUrl = await QRCode.toDataURL(qrPayload, {
        scale: 10,
        margin: 1,
        errorCorrectionLevel: 'L',
        color: { dark: '#000000', light: '#ffffff' },
      });
    }

    // QR frame & sharp pixelated draw
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 0.8;
    drawRoundedRect(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 3);
    ctx.fill();
    ctx.stroke();

    const qrImg = await loadImage(dataUrl);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrImg, qrX + 2, qrY + 2, qrBoxSize - 4, qrBoxSize - 4);
    ctx.imageSmoothingEnabled = true;

    const userAssignedAssets = getUserAssignedAssetsForAsset(asset, allAssets);
    const scanCaption =
      qrMode === 'user_assets' && userAssignedAssets.length > 0 && custodian && custodian !== 'Unassigned'
        ? `SCAN • ${userAssignedAssets.length} ASSETS`
        : 'SCAN ME';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `800 ${isMini ? 6.5 : 7.3}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = '#64748b';
    ctx.fillText(scanCaption, qrX + qrBoxSize / 2, qrY + qrBoxSize + 2);

    // Left text block
    const textMaxW = Math.max(40, qrX - padX - 8);
    const lines = [
      {
        text: `#${assetTag}`,
        font: `900 ${isWide ? 16 : isMini ? 12 : 14.5}px ui-monospace, SFMono-Regular, Menlo, monospace`,
        color: '#0284c7',
        gap: isWide ? 19 : isMini ? 13 : 16,
      },
      {
        text: `S/N: ${serialNo}`,
        font: `700 ${isMini ? 8.2 : 9.8}px ui-monospace, SFMono-Regular, Menlo, monospace`,
        color: '#334155',
        gap: isMini ? 11 : 13.5,
      },
      {
        text: `Model: ${modelName}`,
        font: `600 ${isMini ? 8.2 : 9.8}px system-ui, -apple-system, sans-serif`,
        color: '#334155',
        gap: isMini ? 11 : 13.5,
      },
    ];
    if (department) {
      lines.push({
        text: `Dept: ${department}`,
        font: `600 ${isMini ? 7.8 : 9.2}px system-ui, -apple-system, sans-serif`,
        color: '#64748b',
        gap: isMini ? 10.5 : 13,
      });
    }
    if (custodian && custodian !== 'Unassigned') {
      lines.push({
        text: `User: ${custodian}`,
        font: `700 ${isMini ? 7.8 : 9.2}px system-ui, -apple-system, sans-serif`,
        color: '#059669',
        gap: isMini ? 10.5 : 13,
      });
    }

    const totalTextH = lines.reduce((sum, l) => sum + l.gap, 0);
    let cursorY = bodyTop + Math.max(2, (contentH - totalTextH) / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (const line of lines) {
      ctx.font = line.font;
      ctx.fillStyle = line.color;
      ctx.fillText(fitText(ctx, line.text, textMaxW), padX, cursorY);
      cursorY += line.gap;
    }

    if (isWide) {
      const divY = bodyBottom - 16;
      ctx.save();
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(padX, divY);
      ctx.lineTo(width - padX, divY);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();

      ctx.textBaseline = 'middle';
      ctx.font = '600 9px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'left';
      ctx.fillText(fitText(ctx, `Facility: ${asset?.plant || 'Vitromed'}`, innerW * 0.65), padX, divY + 9);
      ctx.textAlign = 'right';
      ctx.fillText(fitText(ctx, `Status: ${asset?.status || 'Active'}`, innerW * 0.35), width - padX, divY + 9);
    }
  }

  return canvas;
}

/**
 * Tiles multiple rendered asset stickers onto a single print-ready PNG sheet
 * with optional dashed cut guides and crisp margins.
 */
export async function renderMultiStickerSheetCanvas({
  assets = [],
  allAssets = [],
  columns = 3,
  gapPx = 22,
  padPx = 30,
  showCutGuides = true,
  codeType = 'barcode',
  barcodeSource = 'tag',
  qrMode = 'compact',
  labelSize = 'standard',
  width = 310,
  height = 150,
  qrSize = 82,
  scale = 2.5,
}) {
  const safeCols = Math.max(1, Math.min(6, Number(columns) || 3));
  const list = assets.filter(Boolean);
  const rows = Math.max(1, Math.ceil(list.length / safeCols));

  const stickerW = Math.round(width * scale);
  const stickerH = Math.round(height * scale);
  const gap = Math.round(gapPx * scale * 0.55);
  const pad = Math.round(padPx * scale * 0.6);

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = pad * 2 + safeCols * stickerW + (safeCols - 1) * gap;
  sheetCanvas.height = pad * 2 + rows * stickerH + (rows - 1) * gap;

  const ctx = sheetCanvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

  for (let i = 0; i < list.length; i++) {
    const col = i % safeCols;
    const row = Math.floor(i / safeCols);
    const x = pad + col * (stickerW + gap);
    const y = pad + row * (stickerH + gap);

    const stickerCanvas = await renderStickerToCanvas({
      asset: list[i],
      allAssets,
      codeType,
      barcodeSource,
      qrMode,
      labelSize,
      width,
      height,
      qrSize,
      scale,
    });

    if (showCutGuides) {
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1, scale * 0.5);
      ctx.setLineDash([6 * (scale / 2), 4 * (scale / 2)]);
      ctx.strokeRect(x - 4, y - 4, stickerW + 8, stickerH + 8);
      ctx.restore();
    }

    ctx.drawImage(stickerCanvas, x, y, stickerW, stickerH);
  }

  return sheetCanvas;
}

/**
 * Renders exactly up to 6 stickers onto a true A4 portrait canvas (210mm x 297mm, 2 cols x 3 rows)
 * keeping sticker aspect ratio intact with zero stretching and crisp dashed cut guides.
 */
export async function renderA4SixStickerPageCanvas({
  assets = [],
  allAssets = [],
  showCutGuides = true,
  codeType = 'qr',
  barcodeSource = 'tag',
  qrMode = 'compact',
  labelSize = 'standard',
  width = 310,
  height = 150,
  qrSize = 82,
  dpi = 200, // 200 DPI = 1654x2339px (fast, crisp print; 300 DPI for print export)
}) {
  const mmToPx = (mm) => Math.round((mm / 25.4) * dpi);
  const pageW = mmToPx(210);
  const pageH = mmToPx(297);
  const marginX = mmToPx(5);
  const marginY = mmToPx(5);
  const gapX = mmToPx(3);
  const gapY = mmToPx(3);

  const cols = 2;
  const rows = 3;
  const cellW = Math.floor((pageW - marginX * 2 - gapX * (cols - 1)) / cols);
  const cellH = Math.floor((pageH - marginY * 2 - gapY * (rows - 1)) / rows);

  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = pageW;
  pageCanvas.height = pageH;
  const ctx = pageCanvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pageW, pageH);

  // Render high-res stickers proportionally scaled to fill each 2x3 cell
  const innerPad = mmToPx(1);
  const maxDrawW = cellW - innerPad * 2;
  const maxDrawH = cellH - innerPad * 2;
  const stickerScale = Math.min(maxDrawW / width, maxDrawH / height);
  const drawW = Math.round(width * stickerScale);
  const drawH = Math.round(height * stickerScale);
  // Render source sticker at crisp resolution matching target draw size
  const renderScale = Math.max(2, Math.min(4.5, stickerScale * 1.15));

  const items = assets.filter(Boolean).slice(0, 6);

  for (let i = 0; i < items.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cellX = marginX + col * (cellW + gapX);
    const cellY = marginY + row * (cellH + gapY);

    if (showCutGuides) {
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1, Math.round(dpi / 160));
      ctx.setLineDash([Math.round(dpi / 22), Math.round(dpi / 32)]);
      ctx.strokeRect(cellX, cellY, cellW, cellH);
      ctx.restore();
    }

    const stickerCanvas = await renderStickerToCanvas({
      asset: items[i],
      allAssets,
      codeType,
      barcodeSource,
      qrMode,
      labelSize,
      width,
      height,
      qrSize,
      scale: renderScale,
    });

    const dx = cellX + Math.round((cellW - drawW) / 2);
    const dy = cellY + Math.round((cellH - drawH) / 2);
    ctx.drawImage(stickerCanvas, dx, dy, drawW, drawH);
  }

  return pageCanvas;
}

export function downloadCanvasAsPng(canvas, filename) {
  return new Promise((resolve) => {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (!blob) {
          resolve(false);
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        resolve(true);
      }, 'image/png');
    } else {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      resolve(true);
    }
  });
}
