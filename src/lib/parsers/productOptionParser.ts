export type OptionParseStatus =
  | 'parsed'
  | 'partial'
  | 'ambiguous'
  | 'needs_review'
  | 'unparsed';

export type OptionEntryKind =
  | 'color'
  | 'size'
  | 'color_size'
  | 'style_color'
  | 'style_size'
  | 'style_color_size'
  | 'bundle'
  | 'single_size'
  | 'other'
  | 'unknown';

export interface OptionBundleItem {
  item_order: number;
  color_name: string | null;
  quantity: number;
  raw_item_label: string;
}

export interface ParsedOptionEntry {
  raw_label: string;
  normalized_label: string;
  source_order: number;
  entry_kind: OptionEntryKind;
  color_name: string | null;
  size_label: string | null;
  source_size_code: string | null;
  style_name: string | null;
  fit_name: string | null;
  neckline_name: string | null;
  version_name: string | null;
  product_code: string | null;
  availability_note: string | null;
  parse_status: OptionParseStatus;
  parse_confidence: number | null;
  additional_attributes: Record<string, unknown>;
  bundle_items: OptionBundleItem[];
}

export interface ProductOptionParseResult {
  raw_options_text: string;
  normalized_options_text: string;
  items: ParsedOptionEntry[];
  parse_status: OptionParseStatus;
  warnings: string[];
}

type ParsedSizeToken =
  | {
      kind: 'single_size';
      size_label: string;
      source_size_code: null;
      normalized_label: string;
      parse_status: OptionParseStatus;
      parse_confidence: number;
    }
  | {
      kind: 'size';
      size_label: string | null;
      source_size_code: string;
      normalized_label: string;
      parse_status: OptionParseStatus;
      parse_confidence: number;
    };

type ParsedValueResult =
  | {
      kind: 'bundle';
      remainder: string;
      bundle_items: OptionBundleItem[];
      parse_status: OptionParseStatus;
      parse_confidence: number;
    }
  | {
      kind: 'style';
      remainder: string;
      style_name: string | null;
      fit_name: string | null;
      neckline_name: string | null;
      version_name: string | null;
      parse_status: OptionParseStatus;
      parse_confidence: number;
    }
  | {
      kind: 'color';
      remainder: string;
      color_name: string;
      parse_status: OptionParseStatus;
      parse_confidence: number;
    };

const SIZE_ALIAS_TO_CANONICAL: Record<string, string> = {
  'EXTRA SMALL': 'XS',
  SMALL: 'S',
  MEDIUM: 'M',
  LARGE: 'L',
  'EXTRA LARGE': 'XL',
  XS: 'XS',
  S: 'S',
  M: 'M',
  L: 'L',
  XL: 'XL',
  XXL: '2XL',
  '2XL': '2XL',
  '3XL': '3XL',
  '4XL': '4XL',
  FREE: 'ONE',
  F: 'ONE',
  ONE: 'ONE',
  'ONE SIZE': 'ONE',
  ONESIZE: 'ONE',
  'O/S': 'ONE',
  NONE: 'ONE',
  WS: 'WS',
  'S(WOMEN)': 'S',
  WOMEN: 'WOMEN',
};

const NUMERIC_CODE_RE = /^\d+(?:\.\d+)?$/;
const NUMERIC_CODE_WITH_LABEL_RE = /^(\d+(?:\.\d+)?)\s*\(\s*([^)]+?)\s*\)$/;
const NUMERIC_CODE_SIZE_SUFFIX_RE = /^(\d+(?:\.\d+)?)\s*[_-]?\s*size$/i;
const LEADING_INDEX_PREFIX_RE = /^\s*\d{1,2}[.)]\s*/;
const AVAILABILITY_NOTE_RE =
  /^\s*\(([^)]*(?:예약발송|예약|출고예정|프리오더|pre[- ]?order|예약출고)[^)]*)\)\s*(.*)$/i;
const VERSION_PREFIX_RE = /^(.+?)\s*ver[_\s-]*\s*(.+)$/i;
const LEADING_PREFIX_RE = /^\s*\(([^)]+)\)\s*(.+)$/;
const BUNDLE_SPLIT_RE = /\s*\+\s*/;

export function parseProductOptions(rawOptionsText: string | null | undefined): ProductOptionParseResult {
  const raw = rawOptionsText ?? '';
  const sourceItems = splitOptionItems(raw);
  const normalizedOptionsText = sourceItems
    .map((item) => normalizeLabelSpacing(stripLeadingIndexPrefix(item)))
    .join(', ');

  if (!raw.trim()) {
    return {
      raw_options_text: raw,
      normalized_options_text: '',
      items: [],
      parse_status: 'unparsed',
      warnings: [],
    };
  }

  const warnings: string[] = [];
  const items = sourceItems.map((item, index) => parseOptionItem(item, index + 1, warnings));
  const parse_status = summarizeParseStatus(items);

  return {
    raw_options_text: raw,
    normalized_options_text: normalizedOptionsText,
    items,
    parse_status,
    warnings,
  };
}

export function splitOptionItems(rawOptionsText: string): string[] {
  return normalizeSeparators(rawOptionsText)
    .split(/,/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function parseOptionItem(rawItem: string, sourceOrder: number, warnings: string[]): ParsedOptionEntry {
  const rawLabel = rawItem.trim();
  const normalizedLabel = normalizeLabelSpacing(stripLeadingIndexPrefix(rawLabel));
  let working = normalizedLabel;

  const baseEntry: ParsedOptionEntry = {
    raw_label: rawLabel,
    normalized_label: normalizedLabel,
    source_order: sourceOrder,
    entry_kind: 'unknown',
    color_name: null,
    size_label: null,
    source_size_code: null,
    style_name: null,
    fit_name: null,
    neckline_name: null,
    version_name: null,
    product_code: null,
    availability_note: null,
    parse_status: 'unparsed',
    parse_confidence: null,
    additional_attributes: {},
    bundle_items: [],
  };

  const availability = extractAvailabilityNote(working);
  if (availability) {
    baseEntry.availability_note = availability.note;
    baseEntry.additional_attributes.availability_note = availability.note;
    working = availability.remainder;
  }

  const productCode = extractProductCode(working);
  if (productCode) {
    baseEntry.product_code = productCode.code;
    baseEntry.additional_attributes.product_code = productCode.code;
    baseEntry.additional_attributes.product_code_source = productCode.source;
    working = productCode.remainder;
  }

  const explicitSize = parseExplicitSize(working);
  if (explicitSize) {
    applySizeResult(baseEntry, explicitSize);
    baseEntry.additional_attributes.normalized_value = working;
    return baseEntry;
  }

  const colorSize = parseColorSizeCombo(working);
  if (colorSize) {
    baseEntry.entry_kind = 'color_size';
    baseEntry.color_name = colorSize.color_name;
    baseEntry.size_label = colorSize.size_label;
    baseEntry.source_size_code = colorSize.source_size_code;
    baseEntry.parse_status = colorSize.parse_status;
    baseEntry.parse_confidence = colorSize.parse_confidence;
    baseEntry.additional_attributes.detected_path = 'color_size';
    baseEntry.additional_attributes.normalized_value = working;
    if (colorSize.source_size_code) {
      baseEntry.additional_attributes.source_size_code = colorSize.source_size_code;
    }
    return baseEntry;
  }

  const styled = parseStyledValue(working);
  if (styled) {
    baseEntry.entry_kind = styled.kind === 'style' && styled.version_name ? 'style_color' : 'style_color';
    baseEntry.style_name = styled.style_name;
    baseEntry.fit_name = styled.fit_name;
    baseEntry.neckline_name = styled.neckline_name;
    baseEntry.version_name = styled.version_name;
    baseEntry.parse_status = styled.parse_status;
    baseEntry.parse_confidence = styled.parse_confidence;
    baseEntry.additional_attributes.prefix_kind = styled.kind;
    baseEntry.additional_attributes.normalized_value = styled.remainder;

    const afterStyle = styled.remainder;
    const afterStyleSize = parseExplicitSize(afterStyle);
    if (afterStyleSize) {
      if (afterStyleSize.kind === 'single_size') {
        baseEntry.entry_kind = 'style_size';
      } else {
        baseEntry.entry_kind = 'style_color_size';
        baseEntry.source_size_code = afterStyleSize.source_size_code;
      }
      baseEntry.size_label = afterStyleSize.size_label;
      baseEntry.source_size_code = afterStyleSize.source_size_code;
      baseEntry.parse_status = afterStyleSize.parse_status;
      baseEntry.parse_confidence = Math.min(baseEntry.parse_confidence ?? 1, afterStyleSize.parse_confidence);
      return baseEntry;
    }

    const afterStyleColorSize = parseColorSizeCombo(afterStyle);
    if (afterStyleColorSize) {
      baseEntry.entry_kind = 'style_color_size';
      baseEntry.color_name = afterStyleColorSize.color_name;
      baseEntry.size_label = afterStyleColorSize.size_label;
      baseEntry.source_size_code = afterStyleColorSize.source_size_code;
      baseEntry.parse_status = afterStyleColorSize.parse_status;
      baseEntry.parse_confidence = Math.min(
        baseEntry.parse_confidence ?? 1,
        afterStyleColorSize.parse_confidence,
      );
      return baseEntry;
    }

    const residual = classifyResidualValue(afterStyle, warnings);
    if (residual.kind === 'color') {
      baseEntry.entry_kind = 'style_color';
      baseEntry.color_name = residual.color_name;
      baseEntry.parse_status = mergeParseStatus(baseEntry.parse_status, residual.parse_status);
      baseEntry.parse_confidence = Math.min(baseEntry.parse_confidence ?? 1, residual.parse_confidence);
      return baseEntry;
    }
    if (residual.kind === 'bundle') {
      baseEntry.entry_kind = 'bundle';
      baseEntry.bundle_items = residual.bundle_items;
      baseEntry.parse_status = mergeParseStatus(baseEntry.parse_status, residual.parse_status);
      baseEntry.parse_confidence = Math.min(baseEntry.parse_confidence ?? 1, residual.parse_confidence);
      return baseEntry;
    }

    baseEntry.entry_kind = residual.kind === 'style' ? 'other' : baseEntry.entry_kind;
    baseEntry.parse_status = residual.parse_status;
    baseEntry.parse_confidence = residual.parse_confidence;
    if (residual.kind === 'style') {
      baseEntry.additional_attributes.remainder = residual.remainder;
    }
    return baseEntry;
  }

  const bundle = parseBundleValue(working);
  if (bundle) {
    baseEntry.entry_kind = 'bundle';
    baseEntry.bundle_items = bundle.bundle_items;
    baseEntry.parse_status = bundle.parse_status;
    baseEntry.parse_confidence = bundle.parse_confidence;
    baseEntry.additional_attributes.detected_path = 'bundle';
    return baseEntry;
  }

  const residual = classifyResidualValue(working, warnings);
  if (residual.kind === 'color') {
    baseEntry.entry_kind = 'color';
    baseEntry.color_name = residual.color_name;
    baseEntry.parse_status = residual.parse_status;
    baseEntry.parse_confidence = residual.parse_confidence;
    baseEntry.additional_attributes.detected_path = 'color';
    return baseEntry;
  }
  if (residual.kind === 'size') {
    baseEntry.entry_kind = 'size';
    baseEntry.size_label = residual.size_label;
    baseEntry.source_size_code = residual.source_size_code;
    baseEntry.parse_status = residual.parse_status;
    baseEntry.parse_confidence = residual.parse_confidence;
    baseEntry.additional_attributes.detected_path = 'size';
    return baseEntry;
  }
  if (residual.kind === 'bundle') {
    baseEntry.entry_kind = 'bundle';
    baseEntry.bundle_items = residual.bundle_items;
    baseEntry.parse_status = residual.parse_status;
    baseEntry.parse_confidence = residual.parse_confidence;
    baseEntry.additional_attributes.detected_path = 'bundle';
    return baseEntry;
  }

  baseEntry.entry_kind = 'other';
  baseEntry.parse_status = residual.parse_status;
  baseEntry.parse_confidence = residual.parse_confidence;
  baseEntry.additional_attributes.detected_path = 'other';
  baseEntry.additional_attributes.raw_value = working;
  return baseEntry;
}

function summarizeParseStatus(items: ParsedOptionEntry[]): OptionParseStatus {
  if (items.length === 0) {
    return 'unparsed';
  }
  if (items.some((item) => item.parse_status === 'needs_review')) {
    return 'needs_review';
  }
  if (items.some((item) => item.parse_status === 'partial' || item.parse_status === 'ambiguous')) {
    return 'partial';
  }
  return 'parsed';
}

function applySizeResult(entry: ParsedOptionEntry, size: ParsedSizeToken): void {
  entry.entry_kind = size.kind;
  entry.size_label = size.size_label;
  entry.source_size_code = size.source_size_code;
  entry.parse_status = size.parse_status;
  entry.parse_confidence = size.parse_confidence;
  entry.additional_attributes.detected_path = size.kind;
  entry.additional_attributes.normalized_value = size.normalized_label;
  if (size.source_size_code) {
    entry.additional_attributes.source_size_code = size.source_size_code;
  }
}

function parseExplicitSize(text: string): ParsedSizeToken | null {
  const cleaned = normalizeLabelSpacing(text);
  const codeWithLabel = cleaned.match(NUMERIC_CODE_WITH_LABEL_RE);
  if (codeWithLabel) {
    return {
      kind: 'size',
      source_size_code: codeWithLabel[1],
      size_label: normalizeSizeLabel(codeWithLabel[2]),
      normalized_label: `${codeWithLabel[1]}(${normalizeSizeLabel(codeWithLabel[2])})`,
      parse_status: 'parsed',
      parse_confidence: 0.98,
    };
  }

  if (NUMERIC_CODE_SIZE_SUFFIX_RE.test(cleaned)) {
    const code = cleaned.replace(NUMERIC_CODE_SIZE_SUFFIX_RE, '$1');
    return {
      kind: 'size',
      source_size_code: code,
      size_label: null,
      normalized_label: cleaned,
      parse_status: 'needs_review',
      parse_confidence: 0.2,
    };
  }

  if (NUMERIC_CODE_RE.test(cleaned)) {
    return {
      kind: 'size',
      source_size_code: cleaned,
      size_label: null,
      normalized_label: cleaned,
      parse_status: 'needs_review',
      parse_confidence: 0.2,
    };
  }

  const canonical = normalizeSizeLabel(cleaned);
  if (canonical) {
    return {
      kind: 'single_size',
      source_size_code: null,
      size_label: canonical,
      normalized_label: canonical,
      parse_status: 'parsed',
      parse_confidence: 0.99,
    };
  }

  return null;
}

function parseColorSizeCombo(text: string): {
  color_name: string;
  size_label: string;
  source_size_code: string | null;
  parse_status: OptionParseStatus;
  parse_confidence: number;
} | null {
  const cleaned = normalizeLabelSpacing(text);
  const slashCodeMatch = cleaned.match(
    /^(.*?)\/(\d+(?:\.\d+)?\s*\(\s*[^)]+\s*\))$/,
  );
  if (slashCodeMatch) {
    const color = slashCodeMatch[1].trim();
    const size = parseExplicitSize(slashCodeMatch[2]);
    if (color && size) {
      return {
        color_name: color,
        size_label: size.size_label ?? '',
        source_size_code: size.source_size_code,
        parse_status: 'parsed',
        parse_confidence: 0.98,
      };
    }
  }

  const slashSizeMatch = cleaned.match(
    /^(.*?)\/\s*((?:XS|S|M|L|XL|XXL|2XL|3XL|4XL|FREE|F|ONE|O\/S|NONE|WS|SMALL|MEDIUM|LARGE|EXTRA LARGE|EXTRA SMALL|S\(WOMEN\)|WOMEN))$/i,
  );
  if (slashSizeMatch) {
    const color = slashSizeMatch[1].trim();
    const size = normalizeSizeLabel(slashSizeMatch[2]);
    if (color && size) {
      return {
        color_name: color,
        size_label: size,
        source_size_code: null,
        parse_status: 'parsed',
        parse_confidence: 0.98,
      };
    }
  }

  const spaceSizeMatch = cleaned.match(
    /^(.*?)\s+((?:XS|S|M|L|XL|XXL|2XL|3XL|4XL|FREE|F|ONE|O\/S|NONE|WS|SMALL|MEDIUM|LARGE|EXTRA LARGE|EXTRA SMALL|S\(WOMEN\)|WOMEN))$/i,
  );
  if (spaceSizeMatch) {
    const color = spaceSizeMatch[1].trim();
    const size = normalizeSizeLabel(spaceSizeMatch[2]);
    if (color && size) {
      return {
        color_name: color,
        size_label: size,
        source_size_code: null,
        parse_status: 'parsed',
        parse_confidence: 0.97,
      };
    }
  }

  return null;
}

function parseStyledValue(text: string): ParsedValueResult | null {
  const versionMatch = text.match(VERSION_PREFIX_RE);
  if (versionMatch && versionMatch[1].trim() && versionMatch[2].trim()) {
    return {
      kind: 'style',
      remainder: normalizeLabelSpacing(versionMatch[2]),
      style_name: null,
      fit_name: null,
      neckline_name: null,
      version_name: versionMatch[1].trim(),
      parse_status: 'parsed',
      parse_confidence: 0.9,
    };
  }

  const prefixMatch = text.match(LEADING_PREFIX_RE);
  if (!prefixMatch) {
    return null;
  }

  const prefix = prefixMatch[1].trim();
  const remainder = normalizeLabelSpacing(prefixMatch[2]);
  if (!prefix || !remainder) {
    return null;
  }

  const role = classifyPrefixRole(prefix);
  return {
    kind: 'style',
    remainder,
    style_name: role.field === 'style_name' ? prefix : null,
    fit_name: role.field === 'fit_name' ? prefix : null,
    neckline_name: role.field === 'neckline_name' ? prefix : null,
    version_name: null,
    parse_status: 'parsed',
    parse_confidence: 0.88,
  };
}

function classifyPrefixRole(prefix: string): { field: 'style_name' | 'fit_name' | 'neckline_name' } {
  const normalized = prefix.replace(/\s+/g, '').toLowerCase();

  if (
    /카라|라운드|브이넥|v넥|헨리넥|폴로|터틀넥|하이넥|크루넥|스쿱넥/.test(normalized)
  ) {
    return { field: 'neckline_name' };
  }

  if (
    /오버핏|슬림핏|머슬핏|릴렉스핏|루즈핏|세미오버핏|오버|슬림|머슬|릴렉스|루즈|크롭핏/.test(
      normalized,
    )
  ) {
    return { field: 'fit_name' };
  }

  return { field: 'style_name' };
}

function parseBundleValue(text: string): {
  bundle_items: OptionBundleItem[];
  parse_status: OptionParseStatus;
  parse_confidence: number;
} | null {
  if (!text.includes('+')) {
    return null;
  }

  const parts = text
    .split(BUNDLE_SPLIT_RE)
    .map((part) => normalizeLabelSpacing(stripLeadingIndexPrefix(part)))
    .filter((part) => part.length > 0);

  if (parts.length < 2) {
    return null;
  }

  const counts = new Map<string, number>();
  const displayLabels = new Map<string, string>();
  let unknownCount = 0;

  for (const part of parts) {
    const residual = classifyResidualValue(part, []);
    if (residual.kind === 'color') {
      const key = residual.color_name;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (!displayLabels.has(key)) {
        displayLabels.set(key, residual.color_name);
      }
      continue;
    }

    if (residual.kind === 'style') {
      const key = residual.remainder;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (!displayLabels.has(key)) {
        displayLabels.set(key, residual.remainder);
      }
      continue;
    }

    unknownCount += 1;
    const key = part;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!displayLabels.has(key)) {
      displayLabels.set(key, part);
    }
  }

  const bundle_items: OptionBundleItem[] = [];
  let itemOrder = 1;
  for (const [key, quantity] of counts.entries()) {
    bundle_items.push({
      item_order: itemOrder,
      color_name: displayLabels.get(key) ?? key,
      quantity,
      raw_item_label: displayLabels.get(key) ?? key,
    });
    itemOrder += 1;
  }

  return {
    bundle_items,
    parse_status: unknownCount > 0 ? 'needs_review' : 'parsed',
    parse_confidence: unknownCount > 0 ? 0.55 : 0.95,
  };
}

function classifyResidualValue(
  text: string,
  warnings: string[],
): ParsedValueResult | {
  kind: 'size';
  size_label: string | null;
  source_size_code: string | null;
  remainder?: string;
  parse_status: OptionParseStatus;
  parse_confidence: number;
} {
  const cleaned = normalizeLabelSpacing(text);
  if (!cleaned) {
    return {
      kind: 'style',
      remainder: '',
      style_name: null,
      fit_name: null,
      neckline_name: null,
      version_name: null,
      parse_status: 'unparsed',
      parse_confidence: 0,
    };
  }

  const explicit = parseExplicitSize(cleaned);
  if (explicit) {
    return {
      kind: 'size',
      size_label: explicit.size_label,
      source_size_code: explicit.source_size_code,
      parse_status: explicit.parse_status,
      parse_confidence: explicit.parse_confidence,
    };
  }

  const numericCodeMatch = cleaned.match(NUMERIC_CODE_SIZE_SUFFIX_RE);
  if (numericCodeMatch) {
    return {
      kind: 'size',
      size_label: null,
      source_size_code: numericCodeMatch[1],
      parse_status: 'needs_review',
      parse_confidence: 0.2,
    };
  }

  if (NUMERIC_CODE_RE.test(cleaned)) {
    return {
      kind: 'size',
      size_label: null,
      source_size_code: cleaned,
      parse_status: 'needs_review',
      parse_confidence: 0.2,
    };
  }

  const bundle = parseBundleValue(cleaned);
  if (bundle) {
    return {
      kind: 'bundle',
      remainder: cleaned,
      bundle_items: bundle.bundle_items,
      parse_status: bundle.parse_status,
      parse_confidence: bundle.parse_confidence,
    };
  }

  if (isColorLike(cleaned)) {
    return {
      kind: 'color',
      color_name: cleaned,
      parse_status: 'parsed',
      parse_confidence: 0.9,
      remainder: cleaned,
    };
  }

  if (warnings) {
    warnings.push(`unparsed option value: ${cleaned}`);
  }

  return {
    kind: 'style',
    remainder: cleaned,
    style_name: null,
    fit_name: null,
    neckline_name: null,
    version_name: null,
    parse_status: 'needs_review',
    parse_confidence: 0.25,
  };
}

function extractAvailabilityNote(text: string): { note: string; remainder: string } | null {
  const match = text.match(AVAILABILITY_NOTE_RE);
  if (!match) {
    return null;
  }

  const note = normalizeLabelSpacing(match[1]);
  const remainder = normalizeLabelSpacing(match[2]);
  return {
    note,
    remainder,
  };
}

function extractProductCode(text: string):
  | { code: string; remainder: string; source: 'slash' | 'paren' }
  | null {
  const slashIndex = text.lastIndexOf('/');
  if (slashIndex > -1) {
    const candidate = normalizeLabelSpacing(text.slice(slashIndex + 1));
    const remainder = normalizeLabelSpacing(text.slice(0, slashIndex));
    if (isProductCodeCandidate(candidate) && !looksLikeSizeValue(candidate)) {
      return {
        code: candidate,
        remainder,
        source: 'slash',
      };
    }
  }

  const parenMatch = text.match(/^(.*)\(([^)]+)\)\s*$/);
  if (parenMatch) {
    const candidate = normalizeLabelSpacing(parenMatch[2]);
    const remainder = normalizeLabelSpacing(parenMatch[1]);
    if (isProductCodeCandidate(candidate) && !looksLikeSizeValue(candidate)) {
      return {
        code: candidate,
        remainder,
        source: 'paren',
      };
    }
  }

  return null;
}

function isProductCodeCandidate(text: string): boolean {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 4) {
    return false;
  }
  if (looksLikeSizeValue(compact)) {
    return false;
  }
  return /[A-Za-z]/.test(compact) && /\d/.test(compact);
}

function looksLikeSizeValue(text: string): boolean {
  const canonical = normalizeSizeLabel(text);
  if (canonical) {
    return true;
  }
  return NUMERIC_CODE_RE.test(text.trim());
}

function normalizeSizeLabel(text: string): string | null {
  const compact = normalizeLabelSpacing(text).toUpperCase();
  if (!compact) {
    return null;
  }

  const alias = SIZE_ALIAS_TO_CANONICAL[compact];
  if (alias) {
    return alias;
  }

  if (/^(?:XS|S|M|L|XL|2XL|3XL|4XL|WS)$/i.test(compact)) {
    return compact.toUpperCase();
  }

  if (/^\d+(\.\d+)?\([A-Z0-9\/]+\)$/i.test(compact)) {
    return compact;
  }

  return null;
}

function normalizeSeparators(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/，/g, ',')
    .replace(/、/g, ',')
    .replace(/／/g, '/')
    .replace(/＋/g, '+')
    .replace(/＿/g, '_')
    .replace(/｜/g, '|');
}

function normalizeLabelSpacing(text: string): string {
  return normalizeSeparators(text)
    .replace(LEADING_INDEX_PREFIX_RE, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s*\+\s*/g, '+')
    .replace(/\s*\(\s*/g, '(')
    .replace(/\s*\)\s*/g, ') ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stripLeadingIndexPrefix(text: string): string {
  return text.replace(LEADING_INDEX_PREFIX_RE, '').trim();
}

function isColorLike(text: string): boolean {
  if (!text || NUMERIC_CODE_RE.test(text)) {
    return false;
  }
  if (looksLikeSizeValue(text)) {
    return false;
  }
  if (text.includes('+')) {
    return false;
  }
  if (text.includes('/')) {
    return false;
  }
  return /[A-Za-z가-힣]/.test(text);
}

function mergeParseStatus(left: OptionParseStatus, right: OptionParseStatus): OptionParseStatus {
  if (left === 'needs_review' || right === 'needs_review') {
    return 'needs_review';
  }
  if (left === 'partial' || right === 'partial') {
    return 'partial';
  }
  if (left === 'ambiguous' || right === 'ambiguous') {
    return 'ambiguous';
  }
  if (left === 'unparsed' || right === 'unparsed') {
    return 'unparsed';
  }
  return 'parsed';
}
