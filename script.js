// ==========================
// DOM ELEMENTS
// ==========================
const productNameInput = document.getElementById('productName');
const tareWeightInput = document.getElementById('tareWeight');
const lotNumberInput = document.getElementById('lotNumber');
const rememberConfigCheckbox = document.getElementById('rememberConfig');

const btnCaptureScale = document.getElementById('btnCaptureScale');
const btnCaptureLot = document.getElementById('btnCaptureLot');
const fileScaleInput = document.getElementById('fileScale');
const fileLotInput = document.getElementById('fileLot');

const scalePreviewImg = document.getElementById('scalePreview');
const lotPreviewImg = document.getElementById('lotPreview');
const scalePreviewText = document.getElementById('scalePreviewText');
const lotPreviewText = document.getElementById('lotPreviewText');

const grossWeightInput = document.getElementById('grossWeight');
const netWeightInput = document.getElementById('netWeight');
const btnRecalc = document.getElementById('btnRecalc');

const btnExport = document.getElementById('btnExport');
const downloadLink = document.getElementById('downloadLink');

const scaleStatus = document.getElementById('scaleStatus');
const lotStatus = document.getElementById('lotStatus');
const exportStatus = document.getElementById('exportStatus');

const historyDateInput = document.getElementById('historyDate');
const btnViewHistory = document.getElementById('btnViewHistory');
const btnExportPDF = document.getElementById('btnExportPDF');
const btnClearDay = document.getElementById('btnClearDay');
const historyContainer = document.getElementById('historyContainer');

const composeCanvas = document.getElementById('composeCanvas');
const ctx = composeCanvas.getContext('2d');

let scaleImage = null;
let lotImage = null;

// ==========================
// LOCALSTORAGE: CONFIG & LOG
// ==========================
const CONFIG_KEY = 'weighAppConfig';
const LOG_KEY = 'weighAppLog';

// Key to store the next sequence number for exported entries. Each time a log
// entry is created, the sequence value increments. This helps display a
// unique number on the exported image and maintain ordering across sessions.
const SEQ_KEY = 'weighAppSeq';

/**
 * Retrieve and increment the sequence counter stored in localStorage.
 * If no value exists, start from 0. Returns the next sequence number.
 */
function getNextSeq() {
  let seq = 0;
  try {
    seq = parseInt(localStorage.getItem(SEQ_KEY) || '0', 10);
  } catch (e) {
    seq = 0;
  }
  seq += 1;
  localStorage.setItem(SEQ_KEY, seq.toString());
  return seq;
}

function loadConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return;
    const cfg = JSON.parse(raw);
    if (cfg.productName) productNameInput.value = cfg.productName;
    if (cfg.tareWeight) tareWeightInput.value = cfg.tareWeight;
  } catch (e) {
    console.warn('Không đọc được config:', e);
  }
}

function saveConfig() {
  if (!rememberConfigCheckbox.checked) return;
  const cfg = {
    productName: productNameInput.value.trim(),
    tareWeight: tareWeightInput.value.trim(),
  };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

function getLogs() {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    if (!raw) return [];
    return JSON.parse(raw) || [];
  } catch (e) {
    console.warn('Không đọc được log:', e);
    return [];
  }
}

function saveLogs(logs) {
  localStorage.setItem(LOG_KEY, JSON.stringify(logs));
}

function addLogEntry(entry) {
  const logs = getLogs();
  logs.push(entry);
  saveLogs(logs);
}

function deleteLogById(id) {
  const logs = getLogs().filter(l => l.id !== id);
  saveLogs(logs);
}

function clearLogsByDate(dateStr) {
  const logs = getLogs().filter(l => l.date !== dateStr);
  saveLogs(logs);
}

loadConfig();

// Set default ngày lịch sử = hôm nay
(function setDefaultHistoryDate() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  historyDateInput.value = `${yyyy}-${mm}-${dd}`;
})();

// ==========================
// TÍNH NET = GROSS - TARE
// ==========================
function recalcNet() {
  const gross = parseFloat((grossWeightInput.value || '').toString().replace(',', '.')) || 0;
  const tare  = parseFloat((tareWeightInput.value || '').toString().replace(',', '.')) || 0;
  let net = gross - tare;
  if (net < 0) net = 0;
  netWeightInput.value = net.toFixed(3);
}

btnRecalc.addEventListener('click', recalcNet);
tareWeightInput.addEventListener('change', recalcNet);
grossWeightInput.addEventListener('change', recalcNet);

// ==========================
// BUTTON EVENT: CHỌN / CHỤP ẢNH
// ==========================
btnCaptureScale.addEventListener('click', () => fileScaleInput.click());
btnCaptureLot.addEventListener('click', () => fileLotInput.click());

fileScaleInput.addEventListener('change', (e) => handleImageSelect(e, 'scale'));
fileLotInput.addEventListener('change', (e) => handleImageSelect(e, 'lot'));

function handleImageSelect(event, type) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      if (type === 'scale') {
        // store and preview the scale image
        scaleImage = img;
        scalePreviewImg.src = img.src;
        scalePreviewImg.style.display = 'block';
        scalePreviewText.style.display = 'none';
        // perform OCR on the scale image to extract the weight
        runOcrOnImage(img, 'scale');
      } else {
        // store and preview the lot image but do not run OCR on it
        lotImage = img;
        lotPreviewImg.src = img.src;
        lotPreviewImg.style.display = 'block';
        lotPreviewText.style.display = 'none';
        // update status to instruct manual entry of lot number
        lotStatus.textContent = 'Ảnh đã chọn. Vui lòng nhập số lô thủ công.';
        lotStatus.className = 'status-bar status-ok';
        // do not call runOcrOnImage for lot images
      }
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// ==========================
// OCR BẰNG TESSERACT
// ==========================
async function runOcrOnImage(img, type) {
  try {
    // If processing a lot image, skip OCR entirely and return. Lot numbers
    // will be entered manually by the user. Only update status once in
    // handleImageSelect.
    if (type === 'lot') {
      return;
    }

    // For scale images, set a working status while OCR runs
    scaleStatus.textContent = 'Đang nhận diện số kg từ ảnh...';
    scaleStatus.className = 'status-bar';

    const tmpCanvas = document.createElement('canvas');
    const tmpCtx = tmpCanvas.getContext('2d');

    const maxWidth = 640;
    let w = img.width;
    let h = img.height;
    // If the image is wider than the max allowed width, scale it down to
    // reduce the amount of data processed by Tesseract. Maintain aspect ratio.
    if (w > maxWidth) {
      const ratio = maxWidth / w;
      w = maxWidth;
      h = h * ratio;
    }

    tmpCanvas.width = w;
    tmpCanvas.height = h;
    // Apply image processing filters before drawing to the temporary
    // canvas. Grayscale and increased contrast help Tesseract focus on
    // high‑contrast numeric segments (e.g. LED displays). Brightness is
    // slightly increased to help with dark backgrounds. See:
    // https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/filter
    tmpCtx.filter = 'grayscale(1) contrast(2) brightness(1.2)';
    tmpCtx.drawImage(img, 0, 0, w, h);

    // Crop the area most likely to contain the weight display. Many digital
    // scales show numbers in the upper portion of the screen, so we take
    // a central slice of the top half of the image. This reduces noise
    // from surrounding elements (buttons, branding, etc.) and can improve
    // OCR accuracy. If the cropping fails to find text, the original
    // full image is still stored in tmpCanvas for fallback. We use the
    // cropped canvas as the input to Tesseract.
    const cropX = Math.floor(w * 0.1);
    const cropW = Math.floor(w * 0.8);
    const cropY = Math.floor(h * 0.05);
    const cropH = Math.floor(h * 0.5);
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cropW;
    cropCanvas.height = cropH;
    const cropCtx = cropCanvas.getContext('2d');
    // Transfer the cropped portion from tmpCanvas to cropCanvas
    cropCtx.putImageData(
      tmpCtx.getImageData(cropX, cropY, cropW, cropH),
      0,
      0
    );

    // Configure Tesseract to better handle numeric scale displays. We restrict
    // recognition to digits and decimal separators and set page segmentation
    // mode to treat the input as a single line of text. These settings help
    // reduce mis‑detected characters and improve accuracy on LED displays.
    const ocrOptions = {
      tessedit_char_whitelist: '0123456789.,',
      tessedit_pageseg_mode: 7 // single text line
    };
    const result = await Tesseract.recognize(cropCanvas, 'eng', ocrOptions);
    let text = (result.data.text || '').trim();
    text = text.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();

    // Update scale status and fill the gross weight input. If OCR fails,
    // instruct the user to enter the number manually.
    scaleStatus.textContent = text ? `OCR: "${text}" (có thể sửa tay)` : 'Không đọc được rõ. Nhập tay.';
    if (text) {
      // extract the first numeric substring (digits, dots, commas)
      const match = text.match(/[\d.,]+/);
      const val = match ? match[0] : text;
      grossWeightInput.value = val;
      recalcNet();
    }
    scaleStatus.classList.add(text ? 'status-ok' : 'status-error');
  } catch (err) {
    console.error('OCR error:', err);
    if (type === 'scale') {
      scaleStatus.textContent = 'Lỗi OCR, hãy nhập tay.';
      scaleStatus.classList.add('status-error');
    } else {
      lotStatus.textContent = 'Lỗi OCR, hãy nhập tay.';
      lotStatus.classList.add('status-error');
    }
  }
}

// ==========================
// GHÉP ẢNH & THÊM TEXT + LƯU LOG
// ==========================
btnExport.addEventListener('click', () => {
  exportStatus.textContent = '';
  exportStatus.className = 'status-bar';

  const productName = productNameInput.value.trim();
  const tareWeight = tareWeightInput.value.trim();
  const lotNumber = lotNumberInput.value.trim();
  const grossWeight = grossWeightInput.value.trim();
  const netWeight = netWeightInput.value.trim();

  if (!productName || !lotNumber || !grossWeight) {
    exportStatus.textContent = 'Vui lòng nhập đủ Tên sản phẩm, Số lô, Trọng lượng tổng.';
    exportStatus.classList.add('status-error');
    return;
  }

  if (!scaleImage || !lotImage) {
    exportStatus.textContent = 'Bạn chưa chọn/chụp đủ 2 ảnh (màn cân & số lô).';
    exportStatus.classList.add('status-error');
    return;
  }

  saveConfig();

  const now = new Date();
  const dateTimeStr = now.toLocaleString('vi-VN');
  const fileTimeStr = now.toISOString().replace(/[-:T]/g, '').slice(0, 14);

  const targetWidth = 600;
  const imgHeight = 260;
  // Increase infoHeight to accommodate an extra line for the sequence number.
  const infoHeight = 180;

  composeCanvas.width = targetWidth;
  composeCanvas.height = imgHeight * 2 + infoHeight;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, composeCanvas.width, composeCanvas.height);

  function drawScaled(img, yPos) {
    const ratio = Math.min(targetWidth / img.width, imgHeight / img.height);
    const w = img.width * ratio;
    const h = img.height * ratio;
    const x = (targetWidth - w) / 2;
    ctx.drawImage(img, x, yPos, w, h);
  }

  drawScaled(scaleImage, 0);
  drawScaled(lotImage, imgHeight);

  const textStartY = imgHeight * 2 + 16;
  const xMargin = 14;
  ctx.fillStyle = '#000';
  ctx.font = 'bold 16px system-ui';

  // Determine the next sequence number for this entry
  const seq = getNextSeq();

  // Draw information lines including product info, weights, date/time and sequence
  ctx.fillText(`Tên sản phẩm: ${productName}`, xMargin, textStartY);
  ctx.font = '14px system-ui';
  ctx.fillText(`Số lô: ${lotNumber}`, xMargin, textStartY + 22);
  ctx.fillText(`Trọng lượng tổng: ${grossWeight} kg`, xMargin, textStartY + 44);
  ctx.fillText(`Trọng lượng bì: ${tareWeight || '0'} kg`, xMargin, textStartY + 66);
  ctx.fillText(`Trọng lượng tinh: ${netWeight || '0'} kg`, xMargin, textStartY + 88);
  ctx.fillText(`Ngày giờ: ${dateTimeStr}`, xMargin, textStartY + 110);
  ctx.fillText(`Số thứ tự: ${seq}`, xMargin, textStartY + 132);

  const dataUrl = composeCanvas.toDataURL('image/jpeg', 0.9);
  const safeLot = lotNumber.replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `${fileTimeStr}_${safeLot || 'LO'}.jpg`;

  // Provide download link for the composed image
  downloadLink.href = dataUrl;
  downloadLink.download = filename;
  downloadLink.style.display = 'block';

  exportStatus.textContent = 'Đã ghép ảnh & lưu log. Bấm link bên dưới để tải ảnh về.';
  exportStatus.classList.add('status-ok');

  const dateOnly = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  // Persist the composed image and associated metadata in localStorage. Include
  // imageData for PDF export and sequence number for ordering.
  addLogEntry({
    id: fileTimeStr,
    date: dateOnly,
    time: now.toLocaleTimeString('vi-VN'),
    dateTime: dateTimeStr,
    productName,
    lotNumber,
    grossWeight,
    tareWeight: tareWeight || '0',
    netWeight: netWeight || '0',
    filename,
    imageData: dataUrl,
    seq
  });

  if (historyDateInput.value === dateOnly) {
    renderHistoryTable(filterLogsByDate(dateOnly));
  }
});

// ==========================
// LỊCH SỬ: FILTER + HIỂN THỊ
// ==========================
function filterLogsByDate(dateStr) {
  const logs = getLogs();
  if (!dateStr) return logs;
  return logs.filter(l => l.date === dateStr);
}

function renderHistoryTable(logs) {
  if (!logs || logs.length === 0) {
    historyContainer.className = 'history-empty';
    historyContainer.textContent = 'Không có dữ liệu lịch sử cho ngày này.';
    return;
  }

  historyContainer.className = '';
  let html = '<table class="history-table"><thead><tr>' +
    '<th>STT</th><th>Giờ</th><th>Sản phẩm</th><th>Số lô</th><th>Kg tổng</th><th>Kg bì</th><th>Kg tinh</th><th>File ảnh</th><th></th>' +
    '</tr></thead><tbody>';

  logs.forEach(log => {
    const shortFile = (log.filename || '').substring(0, 16);
    html += `<tr>
      <td>${log.seq || ''}</td>
      <td>${log.time || ''}</td>
      <td>${log.productName || ''}</td>
      <td>${log.lotNumber || ''}</td>
      <td>${log.grossWeight || ''}</td>
      <td>${log.tareWeight || ''}</td>
      <td>${log.netWeight || ''}</td>
      <td>${shortFile}</td>
      <td>
        <button class="btn-danger btn-small" data-id="${log.id}" data-action="deleteRow">🗑</button>
      </td>
    </tr>`;
  });

  html += '</tbody></table>';
  historyContainer.innerHTML = html;
}

btnViewHistory.addEventListener('click', () => {
  const dateStr = historyDateInput.value;
  const logs = filterLogsByDate(dateStr);
  renderHistoryTable(logs);
});

// Xoá 1 dòng lịch sử (event delegation)
historyContainer.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action="deleteRow"]');
  if (!btn) return;
  const id = btn.dataset.id;
  if (!id) return;
  if (!confirm('Bạn có chắc muốn xoá dòng lịch sử này?')) return;
  deleteLogById(id);
  const logs = filterLogsByDate(historyDateInput.value);
  renderHistoryTable(logs);
});

// Xoá toàn bộ lịch sử ngày đang chọn
btnClearDay.addEventListener('click', () => {
  const dateStr = historyDateInput.value;
  if (!dateStr) return;
  if (!confirm('Xoá toàn bộ lịch sử của ngày ' + dateStr + ' ?')) return;
  clearLogsByDate(dateStr);
  renderHistoryTable([]);
});

// Lần đầu mở, hiển thị lịch sử hôm nay (nếu có)
(function initHistoryFirstLoad() {
  const logs = filterLogsByDate(historyDateInput.value);
  if (logs.length > 0) {
    renderHistoryTable(logs);
  }
})();

// ==========================
// XUẤT PDF LỊCH SỬ (CÓ CỘT FILE ẢNH)
// ==========================
btnExportPDF.addEventListener('click', () => {
  const dateStr = historyDateInput.value;
  const logs = filterLogsByDate(dateStr);

  exportStatus.textContent = '';
  exportStatus.className = 'status-bar';

  // Only include entries that have image data available (created via 'Lưu & Xuất ảnh').
  const logsWithImages = logs.filter(l => l.imageData);

  if (!logsWithImages || logsWithImages.length === 0) {
    exportStatus.textContent = 'Không có ảnh nào để xuất PDF.';
    exportStatus.classList.add('status-error');
    return;
  }

  try {
    const { jsPDF } = window.jspdf;
    // Create A4 PDF in portrait orientation with mm units
    const doc = new jsPDF('p', 'mm', 'a4');

    // Define layout: 3 columns x 3 rows per page with margins
    const pageWidth = 210;
    const pageHeight = 297;
    const margin = 10;
    const cols = 3;
    const rows = 3;
    const cellWidth = (pageWidth - 2 * margin) / cols;
    const cellHeight = (pageHeight - 2 * margin) / rows;

    logsWithImages.forEach((log, idx) => {
      const pageIndex = Math.floor(idx / (cols * rows));
      const position = idx % (cols * rows);
      const col = position % cols;
      const row = Math.floor(position / cols);

      // For each new page after the first, add a new page
      if (position === 0 && idx > 0) {
        doc.addPage();
      }

      // Compute coordinates for this image
      const xPos = margin + col * cellWidth;
      const yPos = margin + row * cellHeight;

      // Add the image to the PDF. Use JPEG format. Maintain aspect ratio by fitting into the cell.
      try {
        doc.addImage(log.imageData, 'JPEG', xPos, yPos, cellWidth - 2, cellHeight - 2);
      } catch (e) {
        // If the image fails to load, skip it silently
        console.warn('Error adding image to PDF:', e);
      }
    });

    const pdfName = dateStr ? `anh_ghep_${dateStr.replace(/-/g,'')}.pdf` : 'anh_ghep.pdf';
    doc.save(pdfName);
    exportStatus.textContent = `Đã xuất PDF ảnh ghép (${logsWithImages.length} ảnh).`;
    exportStatus.classList.add('status-ok');
  } catch (err) {
    console.error('PDF error:', err);
    exportStatus.textContent = 'Lỗi khi xuất PDF.';
    exportStatus.classList.add('status-error');
  }
});
