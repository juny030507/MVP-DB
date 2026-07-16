-- Musinsa catalog schema
-- This migration creates the catalog structure without dropping existing tables
-- or deleting any data.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  source_file_name text not null,
  source_sheet_name text not null,
  imported_at timestamptz not null default now(),
  total_rows integer not null default 0,
  success_rows integer not null default 0,
  review_rows integer not null default 0,
  failed_rows integer not null default 0,
  constraint import_batches_total_rows_check check (total_rows >= 0),
  constraint import_batches_success_rows_check check (success_rows >= 0),
  constraint import_batches_review_rows_check check (review_rows >= 0),
  constraint import_batches_failed_rows_check check (failed_rows >= 0),
  constraint import_batches_source_file_name_check check (btrim(source_file_name) <> ''),
  constraint import_batches_source_sheet_name_check check (btrim(source_sheet_name) <> '')
);

create index if not exists idx_import_batches_imported_at
  on public.import_batches (imported_at desc);

create table if not exists public.raw_product_rows (
  id uuid primary key default gen_random_uuid(),
  import_batch_id uuid not null references public.import_batches(id) on delete restrict,
  source_row_number integer not null,
  raw_rank text,
  raw_product_name text,
  raw_brand text,
  raw_sale_price text,
  raw_original_price text,
  raw_discount_rate text,
  raw_options_text text,
  raw_measurement_text text,
  raw_size_guide_image_url text,
  raw_product_image_url text,
  raw_product_url text,
  raw_note text,
  raw_data jsonb not null default '{}'::jsonb,
  parse_status text not null default 'pending',
  parse_error text,
  created_at timestamptz not null default now(),
  constraint raw_product_rows_source_row_number_check check (source_row_number > 0),
  constraint raw_product_rows_parse_status_check check (
    parse_status in ('pending', 'parsed', 'partial', 'ambiguous', 'needs_review', 'unparsed', 'failed', 'ignored')
  ),
  constraint raw_product_rows_batch_row_unique unique (import_batch_id, source_row_number)
);

create index if not exists idx_raw_product_rows_import_batch_id
  on public.raw_product_rows (import_batch_id);

create index if not exists idx_raw_product_rows_parse_status
  on public.raw_product_rows (parse_status);

create table if not exists public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  normalized_name text not null,
  created_at timestamptz not null default now(),
  constraint brands_name_check check (btrim(name) <> ''),
  constraint brands_normalized_name_check check (btrim(normalized_name) <> ''),
  constraint brands_normalized_name_key unique (normalized_name)
);

create index if not exists idx_brands_name
  on public.brands (name);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  musinsa_product_id bigint not null,
  brand_id uuid not null references public.brands(id) on delete restrict,
  name text not null,
  product_url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_musinsa_product_id_check check (musinsa_product_id > 0),
  constraint products_name_check check (btrim(name) <> ''),
  constraint products_product_url_check check (btrim(product_url) <> ''),
  constraint products_musinsa_product_id_key unique (musinsa_product_id)
);

create index if not exists idx_products_brand_id
  on public.products (brand_id);

create index if not exists idx_products_product_url
  on public.products (product_url);

do $$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'trg_products_set_updated_at'
  ) then
    create trigger trg_products_set_updated_at
    before update on public.products
    for each row
    execute function public.set_updated_at();
  end if;
end;
$$;

create table if not exists public.product_snapshots (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  import_batch_id uuid not null references public.import_batches(id) on delete restrict,
  ranking integer not null,
  sale_price integer,
  original_price integer,
  displayed_discount_rate numeric(6,2),
  captured_at timestamptz not null default now(),
  constraint product_snapshots_ranking_check check (ranking > 0),
  constraint product_snapshots_sale_price_check check (sale_price is null or sale_price >= 0),
  constraint product_snapshots_original_price_check check (original_price is null or original_price >= 0),
  constraint product_snapshots_discount_rate_check check (
    displayed_discount_rate is null or (displayed_discount_rate >= 0 and displayed_discount_rate <= 100)
  ),
  constraint product_snapshots_product_batch_key unique (product_id, import_batch_id)
);

create index if not exists idx_product_snapshots_product_id
  on public.product_snapshots (product_id);

create index if not exists idx_product_snapshots_import_batch_id
  on public.product_snapshots (import_batch_id);

create index if not exists idx_product_snapshots_captured_at
  on public.product_snapshots (captured_at desc);

create table if not exists public.product_option_entries (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  raw_label text not null,
  normalized_label text not null,
  source_order integer not null,
  entry_kind text not null default 'unknown',
  color_name text,
  size_label text,
  source_size_code text,
  style_name text,
  fit_name text,
  neckline_name text,
  version_name text,
  product_code text,
  availability_note text,
  parse_status text not null default 'unparsed',
  parse_confidence numeric(5,4),
  additional_attributes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint product_option_entries_source_order_check check (source_order > 0),
  constraint product_option_entries_entry_kind_check check (
    entry_kind in (
      'color',
      'size',
      'color_size',
      'style_color',
      'style_size',
      'style_color_size',
      'bundle',
      'single_size',
      'other',
      'unknown'
    )
  ),
  constraint product_option_entries_parse_status_check check (
    parse_status in ('parsed', 'partial', 'ambiguous', 'needs_review', 'unparsed')
  ),
  constraint product_option_entries_parse_confidence_check check (
    parse_confidence is null or (parse_confidence >= 0 and parse_confidence <= 1)
  ),
  constraint product_option_entries_raw_label_check check (btrim(raw_label) <> ''),
  constraint product_option_entries_normalized_label_check check (btrim(normalized_label) <> ''),
  constraint product_option_entries_product_normalized_key unique (product_id, normalized_label)
);

create index if not exists idx_product_option_entries_product_id
  on public.product_option_entries (product_id);

create index if not exists idx_product_option_entries_source_order
  on public.product_option_entries (product_id, source_order);

create index if not exists idx_product_option_entries_entry_kind
  on public.product_option_entries (entry_kind);

create table if not exists public.option_bundle_items (
  id uuid primary key default gen_random_uuid(),
  option_entry_id uuid not null references public.product_option_entries(id) on delete restrict,
  item_order integer not null,
  color_name text,
  quantity integer not null default 1,
  raw_item_label text not null,
  created_at timestamptz not null default now(),
  constraint option_bundle_items_item_order_check check (item_order > 0),
  constraint option_bundle_items_quantity_check check (quantity > 0),
  constraint option_bundle_items_raw_item_label_check check (btrim(raw_item_label) <> ''),
  constraint option_bundle_items_entry_item_key unique (option_entry_id, item_order)
);

create index if not exists idx_option_bundle_items_option_entry_id
  on public.option_bundle_items (option_entry_id);

create table if not exists public.measurement_sources (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  import_batch_id uuid references public.import_batches(id) on delete restrict,
  source_type text not null,
  source_url text,
  raw_measurement_text text,
  raw_payload jsonb not null default '{}'::jsonb,
  confidence_score numeric(5,4),
  verification_status text not null default 'unverified',
  fetched_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  constraint measurement_sources_source_type_check check (
    source_type in ('xlsx_import', 'official_product_page', 'brand_size_chart', 'ai_web_search', 'manual')
  ),
  constraint measurement_sources_verification_status_check check (
    verification_status in ('unverified', 'auto_parsed', 'needs_review', 'verified', 'rejected')
  ),
  constraint measurement_sources_confidence_score_check check (
    confidence_score is null or (confidence_score >= 0 and confidence_score <= 1)
  ),
  constraint measurement_sources_source_url_check check (source_url is null or btrim(source_url) <> '')
);

create index if not exists idx_measurement_sources_product_id
  on public.measurement_sources (product_id);

create index if not exists idx_measurement_sources_import_batch_id
  on public.measurement_sources (import_batch_id);

create index if not exists idx_measurement_sources_status
  on public.measurement_sources (verification_status);

create index if not exists idx_measurement_sources_type
  on public.measurement_sources (source_type);

create table if not exists public.measurement_profiles (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  measurement_source_id uuid not null references public.measurement_sources(id) on delete restrict,
  size_label text,
  source_size_code text,
  style_name text,
  fit_name text,
  length_cm numeric(8,2),
  shoulder_cm numeric(8,2),
  chest_width_cm numeric(8,2),
  sleeve_length_cm numeric(8,2),
  waist_width_cm numeric(8,2),
  hem_width_cm numeric(8,2),
  extra_measurements jsonb not null default '{}'::jsonb,
  raw_row_text text,
  source_row_order integer,
  mapping_status text not null default 'needs_review',
  parse_confidence numeric(5,4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint measurement_profiles_length_check check (length_cm is null or length_cm >= 0),
  constraint measurement_profiles_shoulder_check check (shoulder_cm is null or shoulder_cm >= 0),
  constraint measurement_profiles_chest_width_check check (chest_width_cm is null or chest_width_cm >= 0),
  constraint measurement_profiles_sleeve_length_check check (sleeve_length_cm is null or sleeve_length_cm >= 0),
  constraint measurement_profiles_waist_width_check check (waist_width_cm is null or waist_width_cm >= 0),
  constraint measurement_profiles_hem_width_check check (hem_width_cm is null or hem_width_cm >= 0),
  constraint measurement_profiles_source_row_order_check check (source_row_order is null or source_row_order > 0),
  constraint measurement_profiles_mapping_status_check check (
    mapping_status in ('mapped', 'needs_review', 'unmapped', 'rejected')
  ),
  constraint measurement_profiles_parse_confidence_check check (
    parse_confidence is null or (parse_confidence >= 0 and parse_confidence <= 1)
  ),
  constraint measurement_profiles_dedupe_key unique nulls not distinct (
    product_id,
    size_label,
    source_size_code,
    style_name,
    fit_name,
    length_cm,
    shoulder_cm,
    chest_width_cm,
    sleeve_length_cm,
    waist_width_cm,
    hem_width_cm,
    extra_measurements
  )
);

create index if not exists idx_measurement_profiles_product_id
  on public.measurement_profiles (product_id);

create index if not exists idx_measurement_profiles_measurement_source_id
  on public.measurement_profiles (measurement_source_id);

create index if not exists idx_measurement_profiles_mapping_status
  on public.measurement_profiles (mapping_status);

do $$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'trg_measurement_profiles_set_updated_at'
  ) then
    create trigger trg_measurement_profiles_set_updated_at
    before update on public.measurement_profiles
    for each row
    execute function public.set_updated_at();
  end if;
end;
$$;

create table if not exists public.option_measurement_map (
  option_entry_id uuid primary key references public.product_option_entries(id) on delete restrict,
  measurement_profile_id uuid not null references public.measurement_profiles(id) on delete restrict,
  mapping_method text not null,
  mapping_confidence numeric(5,4) not null default 0.5,
  created_at timestamptz not null default now(),
  constraint option_measurement_map_mapping_method_check check (
    mapping_method in ('explicit_size', 'order_matched', 'deduplicated_repeat', 'manual', 'ai_inferred')
  ),
  constraint option_measurement_map_mapping_confidence_check check (
    mapping_confidence >= 0 and mapping_confidence <= 1
  )
);

create index if not exists idx_option_measurement_map_measurement_profile_id
  on public.option_measurement_map (measurement_profile_id);

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  source_url text not null,
  storage_bucket text,
  storage_path text,
  public_url text,
  mime_type text,
  asset_status text not null default 'external',
  created_at timestamptz not null default now(),
  constraint media_assets_source_url_check check (btrim(source_url) <> ''),
  constraint media_assets_asset_status_check check (
    asset_status in ('external', 'stored', 'pending', 'failed', 'blocked', 'archived')
  ),
  constraint media_assets_source_url_key unique (source_url)
);

create index if not exists idx_media_assets_asset_status
  on public.media_assets (asset_status);

create index if not exists idx_media_assets_public_url
  on public.media_assets (public_url);

create table if not exists public.product_media (
  product_id uuid not null references public.products(id) on delete restrict,
  media_asset_id uuid not null references public.media_assets(id) on delete restrict,
  media_role text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint product_media_media_role_check check (
    media_role in ('main_product_image', 'measurement_method_guide', 'product_size_chart', 'detail_image')
  ),
  constraint product_media_sort_order_check check (sort_order >= 0),
  constraint product_media_pkey primary key (product_id, media_asset_id, media_role)
);

create index if not exists idx_product_media_media_asset_id
  on public.product_media (media_asset_id);

create index if not exists idx_product_media_product_id
  on public.product_media (product_id);

