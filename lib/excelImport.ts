export type ExcelCell = string | number | boolean | Date | null | undefined;

export type ExcelSheetData = {
  sheet: string;
  data: ExcelCell[][];
};

export type ParsedInventoryRow = {
  sheet: string;
  excelRow: number;
  product_name: string;
  brand: string | null;
  model_name: string | null;
  category: string;
  status: string;
  shipment_date: string | null;
  serial_number: string | null;
  imei_1: string | null;
  imei_2: string | null;
  sim_type: string | null;
  description: string | null;
  color: string | null;
  ram_gb: number | null;
  storage_gb: number | null;
  accessories: string | null;
  cost_price_hkd: number | null;
  market_rate_hkd: number | null;
  fx_rate: number | null;
  cargo_fee_hkd: number | null;
  local_transport_naira: number | null;
  selling_price_naira: number | null;
  actual_selling_price_naira: number | null;
  sold_date: string | null;
  sold_by: string | null;
  buyer_location: string | null;
  import_key: string;
};

export type ParsedSheet = {
  name: string;
  supported: boolean;
  rows: ParsedInventoryRow[];
};

const normalizeHeader = (value: unknown) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const cleanText = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text || text === '-' || text === '—' || text === 'N/A') return null;
  return text;
};

const parseNumber = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  if (!text || text === '-' || text === '—') return null;
  const cleaned = text.replace(/[^0-9.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
};

const pad = (n: number) => String(n).padStart(2, '0');

const excelSerialToDate = (serial: number): Date | null => {
  if (!Number.isFinite(serial) || serial <= 0 || serial > 80000) return null;
  const days = Math.floor(serial) - 25569;
  const ms = days * 86400 * 1000 + Math.round((serial % 1) * 86400 * 1000);
  const date = new Date(Date.UTC(1970, 0, 1) + ms);
  return Number.isNaN(date.getTime()) ? null : date;
};

const parseDate = (value: unknown): string | null => {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(
      value.getDate()
    )}`;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = excelSerialToDate(value);
    if (date) {
      return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
        date.getUTCDate()
      )}`;
    }
  }

  let text = String(value).trim();
  if (!text || text === '-') return null;
  text = text.replace(/\/I\//gi, '/1/');

  const iso = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    return `${iso[1]}-${pad(Number(iso[2]))}-${pad(Number(iso[3]))}`;
  }

  const dmy = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmy) {
    const year = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    return `${year}-${pad(Number(dmy[2]))}-${pad(Number(dmy[1]))}`;
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(
      parsed.getDate()
    )}`;
  }

  return null;
};

const parseSerial = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(Math.trunc(value));
  }
  const text = String(value).trim();
  if (!text || text === '-' || text === '—' || text === 'N/A') return null;
  return text;
};

const parseImeis = (value: unknown): [string | null, string | null] => {
  if (value === null || value === undefined) return [null, null];

  const raw =
    typeof value === 'number' && Number.isFinite(value)
      ? String(Math.trunc(value))
      : String(value).replace(/\.0+$/, '');

  const parts = raw
    .split(/[;,\s/|]+/)
    .map((part) => part.replace(/\D/g, ''))
    .filter((part) => part.length >= 10);

  return [parts[0] ?? null, parts[1] ?? null];
};

const parseStatus = (value: unknown): string => {
  const text = String(value ?? '')
    .trim()
    .toLowerCase();
  if (text.includes('sold')) return 'sold';
  if (text.includes('reserv')) return 'reserved';
  if (text.includes('return')) return 'returned';
  if (text.includes('damag')) return 'damaged';
  return 'in_stock';
};

const knownBrand = (text: string): string | null => {
  const lower = text.toLowerCase();
  if (/iphone|ipad|macbook|apple/.test(lower)) return 'Apple';
  if (/samsung|galaxy/.test(lower)) return 'Samsung';
  if (/google|pixel/.test(lower)) return 'Google';
  if (/\bhp\b|elitebook|probook|pavilion/.test(lower)) return 'HP';
  if (/dell|latitude|inspiron|xps/.test(lower)) return 'Dell';
  if (/lenovo|thinkpad/.test(lower)) return 'Lenovo';
  if (/xiaomi|redmi|tecno|infinix|itel|oppo|vivo|oneplus|huawei/.test(lower)) {
    return text.trim().split(/\s+/)[0];
  }
  return null;
};

const composeName = (productLine: string | null, model: string | null) => {
  const words: string[] = [];
  for (const part of [productLine, model]) {
    if (!part) continue;
    for (const word of part.split(/\s+/)) {
      if (!words.some((w) => w.toLowerCase() === word.toLowerCase())) {
        words.push(word);
      }
    }
  }
  return words.join(' ').trim();
};

const guessCategory = (text: string): string => {
  const lower = text.toLowerCase();
  if (
    /laptop|elitebook|latitude|inspiron|macbook|probook|pavilion|xps|thinkpad|notebook/.test(
      lower
    ) ||
    text.includes('💻')
  ) {
    return 'laptop';
  }
  if (/tablet|galaxy tab|\btab\b|ipad/.test(lower) || /galaxy\s*tab/i.test(text)) {
    return 'tablet';
  }
  if (
    /iphone|galaxy s|pixel|redmi|phone|sim\b/.test(lower) ||
    text.includes('📱')
  ) {
    return 'phone';
  }
  return 'other';
};

export function parseSheet(
  sheetName: string,
  matrix: ExcelCell[][]
): ParsedSheet {
  if (!matrix.length) {
    return { name: sheetName, supported: false, rows: [] };
  }

  const header = matrix[0].map(normalizeHeader);
  const col = (aliases: string[]) => {
    for (const alias of aliases) {
      const index = header.indexOf(normalizeHeader(alias));
      if (index >= 0) return index;
    }
    return -1;
  };

  const cProduct = col(['Product Name']);
  const cStatus = col(['Status']);
  const cModel = col(['Model Name']);

  if (cStatus < 0 || (cProduct < 0 && cModel < 0)) {
    return { name: sheetName, supported: false, rows: [] };
  }

  const cSerial = col(['Serial Number']);
  const cImei = col(['IME(s)', 'IMEIs', 'IMEI']);
  const cSim = col(['No of SIMs']);
  const cDescription = col(['Face ID/Description', 'Face ID', 'Description']);
  const cRam = col(['Memory size (GB)']);
  const cStorage = col(['Storage size (GB)']);
  const cColor = col(['Color']);
  const cAccessories = col(['Other Included Hardware']);
  const cCostHkd = col(['Cost Price (HKD)']);
  const cMarketRate = col(['Market Rate']);
  const cFxRate = col(['Rate (HKD to naira)']);
  const cCargo = col(['Cargo Fee (HKD)']);
  const cLocalTransport = col(['Local Transport (LGS-ILR in naira)']);
  const cSelling = col(['Selling Price (naira)']);
  const cActualSelling = col([
    'Actual Selling Price (Naira)',
    'Actual Sales Price (Naira)',
  ]);
  const cShipmentDate = col([
    'Shipment_Date',
    'Shipment Date',
    'Purchase Date',
    'Date',
  ]);
  const cBuyerLocation = col(["Buyer's Location", 'Buyers Location']);
  const cSoldBy = col(['Sold By']);
  const cSoldDate = col(['Sold Date']);

  const valueAt = (row: unknown[], index: number) =>
    index >= 0 ? row[index] : null;

  const rows: ParsedInventoryRow[] = [];

  for (let index = 1; index < matrix.length; index++) {
    const row = matrix[index];
    if (!row || row.every((cell) => cell === null || cell === '')) continue;

    const productLine = cleanText(valueAt(row, cProduct));
    const modelRaw = cleanText(valueAt(row, cModel));
    const statusRaw = valueAt(row, cStatus);
    const serial = parseSerial(valueAt(row, cSerial));
    const [imei1, imei2] = parseImeis(valueAt(row, cImei));

    if (!productLine && !modelRaw && !serial && !imei1) continue;

    const composed = composeName(productLine, modelRaw);
    const productName =
      composed || modelRaw || productLine || 'Unnamed item';
    const brand = knownBrand(`${productLine ?? ''} ${modelRaw ?? ''}`) ?? productLine;
    const description = cleanText(valueAt(row, cDescription));
    const category = guessCategory(`${productName} ${description ?? ''}`);

    const importKey = serial
      ? `serial:${serial.toUpperCase()}`
      : imei1
        ? `imei:${imei1}${imei2 ? `-${imei2}` : ''}`
        : `row:${sheetName}:${index + 1}`;

    rows.push({
      sheet: sheetName,
      excelRow: index + 1,
      product_name: productName,
      brand: brand || null,
      model_name: modelRaw || null,
      category,
      status: parseStatus(statusRaw),
      shipment_date: parseDate(valueAt(row, cShipmentDate)),
      serial_number: serial,
      imei_1: imei1,
      imei_2: imei2,
      sim_type: cleanText(valueAt(row, cSim)),
      description,
      color: cleanText(valueAt(row, cColor)),
      ram_gb: parseNumber(valueAt(row, cRam)),
      storage_gb: parseNumber(valueAt(row, cStorage)),
      accessories: cleanText(valueAt(row, cAccessories)),
      cost_price_hkd: parseNumber(valueAt(row, cCostHkd)),
      market_rate_hkd: parseNumber(valueAt(row, cMarketRate)),
      fx_rate: parseNumber(valueAt(row, cFxRate)),
      cargo_fee_hkd: parseNumber(valueAt(row, cCargo)),
      local_transport_naira: parseNumber(valueAt(row, cLocalTransport)),
      selling_price_naira: parseNumber(valueAt(row, cSelling)),
      actual_selling_price_naira: parseNumber(valueAt(row, cActualSelling)),
      sold_date: parseDate(valueAt(row, cSoldDate)),
      sold_by: cleanText(valueAt(row, cSoldBy)),
      buyer_location: cleanText(valueAt(row, cBuyerLocation)),
      import_key: importKey,
    });
  }

  return { name: sheetName, supported: true, rows };
}

export function analyzeWorkbook(sheets: ExcelSheetData[]): ParsedSheet[] {
  return sheets.map(({ sheet, data }) => parseSheet(sheet, data));
}

function completeness(row: ParsedInventoryRow) {
  return Object.values(row).filter(
    (value) => value !== null && value !== undefined && value !== ''
  ).length;
}

export function mergeRows(rows: ParsedInventoryRow[]): {
  rows: ParsedInventoryRow[];
  duplicates: number;
} {
  const byKey = new Map<string, ParsedInventoryRow>();
  let duplicates = 0;

  for (const row of rows) {
    const existing = byKey.get(row.import_key);

    if (!existing) {
      byKey.set(row.import_key, row);
      continue;
    }

    duplicates++;

    const existingSold = existing.status === 'sold';
    const rowSold = row.status === 'sold';

    if (rowSold && !existingSold) {
      byKey.set(row.import_key, row);
    } else if (rowSold === existingSold && completeness(row) > completeness(existing)) {
      byKey.set(row.import_key, row);
    }
  }

  return { rows: Array.from(byKey.values()), duplicates };
}
