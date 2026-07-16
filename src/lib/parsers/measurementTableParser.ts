export type MeasurementMappingStatus = 'mapped' | 'needs_review' | 'unmapped' | 'rejected';

export type MeasurementParseStatus = 'parsed' | 'partial' | 'needs_review' | 'unparsed';

export type MeasurementField =
  | 'length_cm'
  | 'shoulder_cm'
  | 'chest_width_cm'
  | 'sleeve_length_cm'
  | 'waist_width_cm'
  | 'hem_width_cm';

export interface ParsedMeasurementRow {
  source_row_order: number;
  raw_row_text: string;
  size_label: string | null;
  source_size_code: string | null;
  style_name: string | null;
  fit_name: string | null;
  length_cm: number | null;
  shoulder_cm: number | null;
  chest_width_cm: number | null;
  sleeve_length_cm: number | null;
  waist_width_cm: number | null;
  hem_width_cm: number | null;
  extra_measurements: Record<string, number | null>;
  mapping_status: MeasurementMappingStatus;
  parse_confidence: number | null;
}

export interface ParsedMeasurementHeader {
  raw: string;
  canonical: MeasurementField | null;
}

export interface ParsedMeasurementTable {
  raw_measurement_text: string;
  headers: ParsedMeasurementHeader[];
  rows: ParsedMeasurementRow[];
  parse_status: MeasurementParseStatus;
  warnings: string[];
}

const HEADER_MAP: Record<string, MeasurementField> = {
  총장: 'length_cm',
  어깨너비: 'shoulder_cm',
  가슴단면: 'chest_width_cm',
  소매길이: 'sleeve_length_cm',
  허리단면: 'waist_width_cm',
  밑단단면: 'hem_width_cm',
};

const PLACEHOLDER_RE = /^(?:-|NONE|null|N\/A|NA)?$/i;

export function parseMeasurementTable(rawMeasurementText: string | null | undefined): ParsedMeasurementTable {
  const raw = rawMeasurementText ?? '';
  const warnings: string[] = [];
  const normalized = raw.replace(/\r\n/g, '\n').trim();

  if (!normalized) {
    return {
      raw_measurement_text: raw,
      headers: [],
      rows: [],
      parse_status: 'unparsed',
      warnings,
    };
  }

  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    warnings.push('measurement table does not contain a header and data rows');
    return {
      raw_measurement_text: raw,
      headers: [],
      rows: [],
      parse_status: 'unparsed',
      warnings,
    };
  }

  const headerParts = splitMeasurementRow(lines[0]);
  const headers = headerParts.map((header) => ({
    raw: header,
    canonical: canonicalizeMeasurementHeader(header),
  }));

  const rows = lines.slice(1).map((line, index) => parseMeasurementRow(line, index + 1, headers, warnings));
  const parse_status = rows.length > 0 ? 'parsed' : 'unparsed';

  return {
    raw_measurement_text: raw,
    headers,
    rows,
    parse_status,
    warnings,
  };
}

export function canonicalizeMeasurementHeader(header: string): MeasurementField | null {
  const normalized = normalizeHeaderKey(header);
  return HEADER_MAP[normalized] ?? null;
}

function parseMeasurementRow(
  rawRowText: string,
  sourceRowOrder: number,
  headers: ParsedMeasurementHeader[],
  warnings: string[],
): ParsedMeasurementRow {
  const parts = splitMeasurementRow(rawRowText);
  const row: ParsedMeasurementRow = {
    source_row_order: sourceRowOrder,
    raw_row_text: rawRowText.trim(),
    size_label: null,
    source_size_code: null,
    style_name: null,
    fit_name: null,
    length_cm: null,
    shoulder_cm: null,
    chest_width_cm: null,
    sleeve_length_cm: null,
    waist_width_cm: null,
    hem_width_cm: null,
    extra_measurements: {},
    mapping_status: 'needs_review',
    parse_confidence: 0.75,
  };

  for (let index = 0; index < headers.length; index += 1) {
    const header = headers[index];
    const value = normalizeMeasurementValue(parts[index] ?? '');

    if (header.canonical) {
      row[header.canonical] = value;
      continue;
    }

    row.extra_measurements[header.raw] = value;
  }

  if (parts.length > headers.length) {
    for (let index = headers.length; index < parts.length; index += 1) {
      const key = `extra_column_${index - headers.length + 1}`;
      row.extra_measurements[key] = normalizeMeasurementValue(parts[index] ?? '');
      warnings.push(`measurement row ${sourceRowOrder} contained extra cell data without a header`);
    }
  }

  return row;
}

function splitMeasurementRow(rowText: string): string[] {
  return rowText.split('|').map((part) => part.trim());
}

function normalizeMeasurementValue(value: string): number | null {
  const trimmed = value.trim();
  if (PLACEHOLDER_RE.test(trimmed) || trimmed === '') {
    return null;
  }

  const sanitized = trimmed.replace(/,/g, '');
  const numeric = Number(sanitized);
  if (Number.isFinite(numeric)) {
    return numeric;
  }

  return null;
}

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .replace(/\s+/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[._-]/g, '')
    .toLowerCase();
}

