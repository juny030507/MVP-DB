# Musinsa Catalog Database ERD

이 문서는 `supabase/migrations/20260716_103243_create_musinsa_catalog.sql`에서 생성하는 테이블 구조를 설명한다.

## ER Diagram

```mermaid
erDiagram
  import_batches ||--o{ raw_product_rows : contains
  brands ||--o{ products : owns
  products ||--o{ product_snapshots : captures
  products ||--o{ product_option_entries : has
  product_option_entries ||--o{ option_bundle_items : expands
  products ||--o{ measurement_sources : has
  measurement_sources ||--o{ measurement_profiles : yields
  product_option_entries ||--o| option_measurement_map : maps
  measurement_profiles ||--o{ option_measurement_map : referenced_by
  media_assets ||--o{ product_media : reused_in
  products ||--o{ product_media : displays
```

## Table Roles

### `import_batches`

- 엑셀 import 한 번을 하나의 배치로 기록한다.
- `source_file_name`, `source_sheet_name`, `imported_at`, 집계 카운트를 저장한다.
- 행 수 집계용 메타 테이블이다.

### `raw_product_rows`

- 엑셀의 원본 행을 그대로 보존하는 staging 테이블이다.
- `raw_options_text`, `raw_measurement_text`, `raw_data`를 포함해 원본 문자열을 절대 버리지 않는다.
- `import_batch_id`와 `source_row_number` 조합이 unique다.

### `brands`

- 브랜드 마스터 테이블이다.
- `normalized_name`에 unique 제약을 둬서 동일 브랜드의 중복 생성을 막는다.

### `products`

- 상품의 비교적 변하지 않는 기본 정보만 담는다.
- `musinsa_product_id`가 unique 키다.
- 상품명은 식별자로 사용하지 않는다.

### `product_snapshots`

- 순위, 가격, 정가, 할인율 같은 수집 시점 데이터를 저장한다.
- `product_id + import_batch_id` 조합이 unique다.
- 가격 스냅샷은 시간에 따라 누적될 수 있다.

### `product_option_entries`

- `컬러` 원문을 쉼표 기준으로 나눈 옵션 항목을 저장한다.
- `raw_label`은 원문 보존용, `normalized_label`은 중복 방지 및 정규화용이다.
- `entry_kind`, `parse_status`, `parse_confidence`로 해석 상태를 관리한다.

### `option_bundle_items`

- `화이트+블랙`, `블랙+블랙+화이트`처럼 묶음 옵션을 펼쳐 저장한다.
- `option_entry_id + item_order`를 통해 항목 순서를 보존한다.

### `measurement_sources`

- 실측값의 출처와 검증 상태를 분리해서 기록한다.
- `source_type`은 `xlsx_import`, `official_product_page`, `brand_size_chart`, `ai_web_search`, `manual` 중 하나다.
- `verification_status`는 `unverified`, `auto_parsed`, `needs_review`, `verified`, `rejected` 중 하나다.

### `measurement_profiles`

- 실제 의류 실측값을 저장한다.
- `chest_width_cm`을 사용하고, `chest_circumference_cm`은 사용하지 않는다.
- `product_id`, 사이즈 코드, 스타일, 핏, 치수 조합이 같으면 unique 제약으로 중복을 막는다.
- 색상이 달라도 같은 실측 프로필이면 공유할 수 있도록 설계했다.

### `option_measurement_map`

- 옵션 항목과 실측 프로필을 연결하는 매핑 테이블이다.
- 하나의 옵션은 하나의 실측 프로필만 가리키고, 하나의 실측 프로필은 여러 옵션에서 공유될 수 있다.
- `mapping_method`와 `mapping_confidence`로 자동/수동 연결 근거를 남긴다.

### `media_assets`

- 제품 이미지와 사이즈 가이드 이미지의 URL을 자산 단위로 관리한다.
- `source_url` unique 제약으로 같은 URL을 중복 저장하지 않는다.
- 외부 URL과 Supabase Storage URL을 모두 지원할 수 있다.

### `product_media`

- 상품과 이미지 자산을 연결하는 테이블이다.
- `media_role`로 대표 이미지, 사이즈 가이드, 상세 이미지 등을 구분한다.
- 같은 이미지 자산이 여러 상품에 재사용될 수 있다.

## 주요 제약조건 요약

- `import_batches`
  - 행 수 카운트는 모두 0 이상이어야 한다.

- `raw_product_rows`
  - `import_batch_id + source_row_number` unique
  - `parse_status`는 정해진 상태값만 허용한다.

- `brands`
  - `normalized_name` unique

- `products`
  - `musinsa_product_id` unique
  - `brand_id`는 `brands.id`를 참조한다.

- `product_snapshots`
  - `product_id + import_batch_id` unique
  - 가격과 할인율은 음수 불가

- `product_option_entries`
  - `product_id + normalized_label` unique
  - `entry_kind`, `parse_status`, `parse_confidence`를 제한한다.

- `option_bundle_items`
  - `option_entry_id + item_order` unique

- `measurement_sources`
  - `source_type`, `verification_status`, `confidence_score`를 제한한다.

- `measurement_profiles`
  - 치수 값은 음수 불가
  - `product_id` 기준으로 중복 프로필을 dedupe한다.

- `option_measurement_map`
  - `option_entry_id`가 primary key
  - `mapping_method`와 `mapping_confidence`를 제한한다.

- `media_assets`
  - `source_url` unique
  - `asset_status`를 제한한다.

- `product_media`
  - `(product_id, media_asset_id, media_role)` composite primary key

## 검토 포인트

1. 원본 데이터가 `raw_product_rows`에 모두 남는지 확인한다.
2. `product_option_entries.normalized_label`이 옵션 중복을 충분히 막는지 확인한다.
3. `measurement_profiles`의 unique 제약이 같은 치수 프로필 공유 요구를 만족하는지 확인한다.
4. `media_assets.source_url` unique 제약으로 이미지가 한 번만 저장되는지 확인한다.
5. `option_measurement_map`이 하나의 옵션에서 하나의 실측 프로필만 가리키는지 확인한다.
