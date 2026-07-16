import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseMeasurementTable } from '../src/lib/parsers/measurementTableParser';

describe('parseMeasurementTable', () => {
  it('maps canonical measurement headers', () => {
    const table = parseMeasurementTable(
      '총장 | 어깨너비 | 가슴단면 | 소매길이\n64 | 45 | 51 | 15\n66 | 47 | 53 | 16\n68 | 49 | 55 | 17',
    );

    assert.equal(table.parse_status, 'parsed');
    assert.equal(table.rows.length, 3);
    assert.equal(table.headers[0].canonical, 'length_cm');
    assert.equal(table.headers[1].canonical, 'shoulder_cm');
    assert.equal(table.headers[2].canonical, 'chest_width_cm');
    assert.equal(table.headers[3].canonical, 'sleeve_length_cm');
    assert.equal(table.rows[0].length_cm, 64);
    assert.equal(table.rows[0].shoulder_cm, 45);
    assert.equal(table.rows[0].chest_width_cm, 51);
    assert.equal(table.rows[0].sleeve_length_cm, 15);
    assert.equal(table.rows[0].size_label, null);
    assert.equal(table.rows[0].mapping_status, 'needs_review');
    assert.equal(table.rows[0].source_row_order, 1);
  });

  it('stores unsupported headers in extra_measurements', () => {
    const table = parseMeasurementTable(
      '총장 | 어깨너비 | 가슴단면 | 소매길이 | 옆트임\n64 | 45 | 51 | - | 5\n66 | NONE | 53 | 16 | 6',
    );

    assert.equal(table.rows.length, 2);
    assert.deepEqual(table.rows[0].extra_measurements, { 옆트임: 5 });
    assert.equal(table.rows[0].sleeve_length_cm, null);
    assert.equal(table.rows[1].shoulder_cm, null);
    assert.deepEqual(table.rows[1].extra_measurements, { 옆트임: 6 });
  });

  it('keeps repeated measurement rows in order without inferring size labels', () => {
    const table = parseMeasurementTable(
      '총장 | 어깨너비 | 가슴단면 | 소매길이\n61 | 51 | 52 | 19\n63 | 53 | 54 | 20\n65 | 55 | 56 | 21\n61 | 51 | 52 | 19\n63 | 53 | 54 | 20\n65 | 55 | 56 | 21',
    );

    assert.equal(table.rows.length, 6);
    assert.equal(table.rows[0].source_row_order, 1);
    assert.equal(table.rows[5].source_row_order, 6);
    for (const row of table.rows) {
      assert.equal(row.size_label, null);
      assert.equal(row.mapping_status, 'needs_review');
    }
  });
});

