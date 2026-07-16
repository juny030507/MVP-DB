import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseProductOptions } from '../src/lib/parsers/productOptionParser';

function getEntry(result: ReturnType<typeof parseProductOptions>, rawLabel: string) {
  const entry = result.items.find((item) => item.raw_label === rawLabel);
  assert.ok(entry, `missing entry for ${rawLabel}`);
  return entry;
}

describe('parseProductOptions', () => {
  it('parses explicit size codes with labels', () => {
    const result = parseProductOptions('1 (M), 2 (L), 3 (XL), 4 (2XL)');

    assert.equal(result.items.length, 4);
    assert.equal(getEntry(result, '1 (M)').source_size_code, '1');
    assert.equal(getEntry(result, '1 (M)').size_label, 'M');
    assert.equal(getEntry(result, '2 (L)').source_size_code, '2');
    assert.equal(getEntry(result, '2 (L)').size_label, 'L');
    assert.equal(getEntry(result, '3 (XL)').source_size_code, '3');
    assert.equal(getEntry(result, '3 (XL)').size_label, 'XL');
    assert.equal(getEntry(result, '4 (2XL)').source_size_code, '4');
    assert.equal(getEntry(result, '4 (2XL)').size_label, '2XL');
    assert.equal(getEntry(result, '1 (M)').entry_kind, 'size');
    assert.equal(getEntry(result, '1 (M)').color_name, null);
  });

  it('parses color-size combinations', () => {
    const result = parseProductOptions('화이트 M, 화이트 L, 블랙 M, 블랙 L');

    assert.equal(result.items.length, 4);
    for (const label of ['화이트 M', '화이트 L', '블랙 M', '블랙 L']) {
      const entry = getEntry(result, label);
      assert.equal(entry.entry_kind, 'color_size');
      assert.ok(entry.color_name);
      assert.ok(entry.size_label);
      assert.equal(entry.parse_status, 'parsed');
    }
  });

  it('parses slash-based color-size combinations', () => {
    const result = parseProductOptions('블랙/S, 블랙/M, 블랙/L');

    assert.equal(result.items.length, 3);
    assert.equal(getEntry(result, '블랙/S').entry_kind, 'color_size');
    assert.equal(getEntry(result, '블랙/S').color_name, '블랙');
    assert.equal(getEntry(result, '블랙/S').size_label, 'S');
    assert.equal(getEntry(result, '블랙/M').size_label, 'M');
    assert.equal(getEntry(result, '블랙/L').size_label, 'L');
  });

  it('parses neckline or style prefixes', () => {
    const result = parseProductOptions('(카라)네이비, (라운드)아이보리');

    assert.equal(result.items.length, 2);
    assert.equal(getEntry(result, '(카라)네이비').entry_kind, 'style_color');
    assert.equal(getEntry(result, '(카라)네이비').neckline_name, '카라');
    assert.equal(getEntry(result, '(카라)네이비').color_name, '네이비');
    assert.equal(getEntry(result, '(라운드)아이보리').entry_kind, 'style_color');
    assert.equal(getEntry(result, '(라운드)아이보리').neckline_name, '라운드');
    assert.equal(getEntry(result, '(라운드)아이보리').color_name, '아이보리');
  });

  it('parses version-prefixed colors', () => {
    const result = parseProductOptions('냉감ver_블랙');

    assert.equal(result.items.length, 1);
    const entry = result.items[0];
    assert.equal(entry.version_name, '냉감');
    assert.equal(entry.color_name, '블랙');
    assert.equal(entry.entry_kind, 'style_color');
    assert.equal(entry.parse_status, 'parsed');
  });

  it('parses bundles and bundle items', () => {
    const result = parseProductOptions('화이트+블랙, 블랙+블랙');

    assert.equal(result.items.length, 2);
    const whiteBlack = getEntry(result, '화이트+블랙');
    const blackBlack = getEntry(result, '블랙+블랙');

    assert.equal(whiteBlack.entry_kind, 'bundle');
    assert.equal(whiteBlack.bundle_items.length, 2);
    assert.deepEqual(
      whiteBlack.bundle_items.map((item) => ({
        item_order: item.item_order,
        color_name: item.color_name,
        quantity: item.quantity,
      })),
      [
        { item_order: 1, color_name: '화이트', quantity: 1 },
        { item_order: 2, color_name: '블랙', quantity: 1 },
      ],
    );

    assert.equal(blackBlack.entry_kind, 'bundle');
    assert.equal(blackBlack.bundle_items.length, 1);
    assert.equal(blackBlack.bundle_items[0].color_name, '블랙');
    assert.equal(blackBlack.bundle_items[0].quantity, 2);
  });

  it('marks numeric-only codes as needs review instead of colors', () => {
    const result = parseProductOptions('1, 2, 3');

    assert.equal(result.items.length, 3);
    for (const label of ['1', '2', '3']) {
      const entry = getEntry(result, label);
      assert.equal(entry.entry_kind, 'size');
      assert.equal(entry.source_size_code, label);
      assert.equal(entry.size_label, null);
      assert.equal(entry.parse_status, 'needs_review');
      assert.equal(entry.color_name, null);
    }
  });

  it('treats one-size labels as single sizes', () => {
    const result = parseProductOptions('O/S, ONE, NONE, F');

    assert.equal(result.items.length, 4);
    for (const label of ['O/S', 'ONE', 'NONE', 'F']) {
      const entry = getEntry(result, label);
      assert.equal(entry.entry_kind, 'single_size');
      assert.equal(entry.parse_status, 'parsed');
      assert.equal(entry.color_name, null);
      assert.ok(entry.size_label);
    }
  });

  it('extracts availability notes', () => {
    const result = parseProductOptions('(7/20 예약발송) Black');

    assert.equal(result.items.length, 1);
    const entry = result.items[0];
    assert.equal(entry.availability_note, '7/20 예약발송');
    assert.equal(entry.color_name, 'Black');
    assert.equal(entry.entry_kind, 'color');
  });

  it('separates product code from color without treating it as bundle', () => {
    const result = parseProductOptions('Black/MIWHWG929A');

    assert.equal(result.items.length, 1);
    const entry = result.items[0];
    assert.equal(entry.color_name, 'Black');
    assert.equal(entry.product_code, 'MIWHWG929A');
    assert.equal(entry.entry_kind, 'color');
    assert.equal(entry.bundle_items.length, 0);
  });

  it('parses color plus size code combinations', () => {
    const result = parseProductOptions('Olive/1(S)');

    assert.equal(result.items.length, 1);
    const entry = result.items[0];
    assert.equal(entry.color_name, 'Olive');
    assert.equal(entry.source_size_code, '1');
    assert.equal(entry.size_label, 'S');
    assert.equal(entry.entry_kind, 'color_size');
    assert.equal(entry.parse_status, 'parsed');
  });
});

