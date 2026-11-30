# FITVISION 3D (FV3D) — DATABASE ARCHITECTURE SPECIFICATION

> **Hệ quản trị:** PostgreSQL 16 (UUID, JSONB, Schema Isolation: `auth`, `commerce`, `measurement`)  
> **Công cụ trực quan hóa ERD:** [dbdiagram.io](https://dbdiagram.io) (DBML chuẩn hóa theo kiến trúc Microservices hiện hành)  
> **Quy tắc cô lập:** Mỗi microservice truy cập schema riêng qua `search_path` (`auth`, `commerce`, `measurement`). Không JOIN trực tiếp chéo schema ở tầng SQL; trao đổi dữ liệu liên vùng qua `/internal/*` APIs.

---

## 1. MÃ NGUỒN DBML HOÀN CHỈNH (3 SCHEMAS MICROSERVICES)

```dbml
// ========================================================
// --- SCHEMA 1: auth (services/auth-service :5001) ---
// ========================================================
Table auth.users {
  id uuid [pk, default: `gen_random_uuid()`]
  email varchar(254) [unique, not null]
  password_hash varchar(255) [not null]
  full_name varchar(100) [not null]
  phone varchar(15)
  role varchar(20) [not null, default: 'USER', note: 'ADMIN | SHOP_OWNER | USER']
  status varchar(20) [not null, default: 'PENDING_VERIFY', note: 'PENDING_VERIFY | PENDING_APPROVAL | ACTIVE | LOCKED | BANNED']
  failed_login_attempts int [not null, default: 0]
  lockout_until timestamptz
  last_login_at timestamptz
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]
}

Table auth.refresh_tokens {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null]
  token_hash varchar(64) [not null]
  token_family uuid [not null]
  is_revoked boolean [not null, default: false]
  expires_at timestamptz [not null]
  created_at timestamptz [not null, default: `now()`]
}

Table auth.system_audit_logs {
  id bigserial [pk]
  user_id uuid [null]
  measurement_id uuid [null]
  action_type varchar(120) [not null]
  execution_time_ms int [not null, default: 0]
  zero_retention_flag boolean [not null, default: true]
  ip_address_hash varchar(64) [not null]
  created_at timestamptz [not null, default: `now()`]
}

// ========================================================
// --- SCHEMA 2: commerce (services/commerce-service :5002) ---
// ========================================================
Table commerce.shops {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [unique, not null, note: 'Logical ref -> auth.users.id']
  shop_name varchar(150) [not null]
  brand_slug varchar(160)
  phone_number varchar(15) [not null]
  shop_address varchar(255) [not null]
  city varchar(120)
  contact_email varchar(255)
  paypal_payout_email varchar(160) [note: 'Email PayPal nhận giải ngân Payouts v1']
  logo_url text
  banner_url text
  tagline varchar(255)
  description text
  is_verified boolean [not null, default: false]
  is_mall boolean [not null, default: false]
  operational_mode varchar(20) [not null, default: 'ACTIVE', note: 'ACTIVE | VACATION']
  status varchar(30) [not null, default: 'PENDING', note: 'PENDING | APPROVED | REJECTED | SUSPENDED']
  rejection_reason text
  reviewed_by uuid
  approved_at timestamptz
  reviewed_at timestamptz
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]
}

Table commerce.products {
  id varchar(64) [pk]
  shop_id uuid
  brand_name varchar(120) [not null]
  name varchar(255) [not null]
  name_en varchar(255)
  slug varchar(255) [unique, not null]
  category varchar(60) [not null]
  gender_target varchar(20) [not null]
  price numeric(12,0) [not null]
  sale_price numeric(12,0)
  rating numeric(3,2) [default: 5.0]
  reviews_count int [default: 0]
  fabric_material text
  stretch_type varchar(80)
  image_url text
  secondary_image_url text
  video_url text
  description text
  is_bestseller boolean [default: false]
  is_mall boolean [default: false]
  is_hidden boolean [default: false]
  variants jsonb [not null, note: 'Biến thể size/color/sku/stock/spec ISO']
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]
}

Table commerce.orders {
  id varchar(48) [pk]
  customer_id uuid [not null, note: 'Logical ref -> auth.users.id']
  shop_id uuid
  payment_group_id varchar(48)
  status varchar(30) [not null, note: 'pending | confirmed | shipping | completed | cancelled']
  payment_method varchar(30) [not null, default: 'paypal']
  payment_status varchar(30) [not null, default: 'unpaid', note: 'unpaid | paid | refunded']
  payout_status varchar(30) [not null, default: 'PENDING_DELIVERY', note: 'PENDING_DELIVERY | READY_FOR_PAYOUT | PROCESSING | PAID_OUT | EXCLUDED']
  paypal_order_id varchar(64)
  paypal_capture_id varchar(64)
  exchange_rate_vnd integer [not null, default: 25400]
  paid_amount_usd numeric(12,2)
  paypal_fee_usd numeric(12,2) [not null, default: 0]
  platform_fee_rate numeric(6,4) [not null, default: 0.05]
  subtotal numeric(12,0) [not null]
  shipping_fee numeric(12,0) [not null, default: 0]
  discount_amount numeric(12,0) [not null, default: 0]
  total_amount numeric(12,0) [not null]
  recipient jsonb [not null]
  items jsonb [not null]
  completed_at timestamptz
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]
}

Table commerce.shop_payouts {
  id uuid [pk, default: `gen_random_uuid()`]
  shop_id uuid [not null]
  batch_id varchar(64) [not null]
  sender_batch_id varchar(80)
  sender_item_id varchar(80)
  payout_item_id varchar(64)
  recipient_email varchar(160) [not null]
  order_ids jsonb [not null]
  gross_vnd numeric(12,0) [not null]
  paypal_fee_vnd numeric(12,0) [not null]
  platform_fee_vnd numeric(12,0) [not null]
  net_payout_vnd numeric(12,0) [not null]
  net_payout_usd numeric(12,2) [not null]
  status varchar(30) [not null, note: 'PROCESSING | SUCCESS | FAILED']
  note text
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]
}

Table commerce.vouchers {
  code varchar(40) [pk]
  discount_type varchar(20) [not null]
  discount_value numeric(12,0) [not null]
  is_active boolean [not null, default: true]
  show_on_storefront boolean [not null, default: false]
}

Table commerce.user_memberships {
  user_id uuid [pk]
  tier_id varchar(30) [not null]
  total_spend numeric(14,0) [not null, default: 0]
  bonus_points int [not null, default: 0]
  unlocked_codes jsonb
}

Table commerce.membership_point_logs {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null]
  action_type varchar(40) [not null]
  points_delta int [not null]
  created_at timestamptz [not null, default: `now()`]
}

Table commerce.product_reviews {
  id uuid [pk, default: `gen_random_uuid()`]
  product_id varchar(64) [not null]
  user_id uuid [not null]
  rating int [not null]
  comment text
  is_verified_purchase boolean [default: false]
  shop_reply text
  created_at timestamptz [not null, default: `now()`]
}

Table commerce.platform_settings {
  key varchar(80) [pk]
  value jsonb [not null]
  updated_at timestamptz [not null, default: `now()`]
}

// ========================================================
// --- SCHEMA 3: measurement (measurement-assistant-service :5003) ---
// ========================================================
Table measurement.biometric_inputs {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null, note: 'Logical ref -> auth.users.id']
  stature_cm numeric(5,2) [not null]
  weight_kg numeric(5,2) [not null]
  gender varchar(10) [not null, note: 'male | female | neutral']
  calculated_bmi numeric(4,2)
  created_at timestamptz [not null, default: `now()`]
}

Table measurement.measurements {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null]
  input_id uuid [not null]
  chest_circ_cm numeric(5,2) [not null]
  waist_circ_cm numeric(5,2) [not null]
  hip_circ_cm numeric(5,2) [not null]
  inseam_cm numeric(5,2)
  shoulder_breadth_cm numeric(5,2)
  arm_length_cm numeric(5,2)
  bicep_circ_cm numeric(5,2)
  wrist_circ_cm numeric(5,2)
  thigh_circ_cm numeric(5,2)
  calf_circ_cm numeric(5,2)
  ankle_circ_cm numeric(5,2)
  extraction_confidence numeric(3,2)
  source varchar(20) [not null, default: 'scan']
  is_live_backend boolean [not null, default: false]
  execution_time_ms integer [not null, default: 0]
  created_at timestamptz [not null, default: `now()`]
}

Table measurement.mesh_parameters {
  id uuid [pk, default: `gen_random_uuid()`]
  measurement_id uuid [unique, not null]
  base_gender_mesh varchar(20) [not null]
  scale_chest numeric(5,3) [not null]
  scale_waist numeric(5,3) [not null]
  scale_hips numeric(5,3) [not null]
  morph_payload jsonb
  created_at timestamptz [not null, default: `now()`]
}

Table measurement.measurement_jobs {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [null]
  status varchar(20) [not null, note: 'PENDING | PROCESSING | SUCCEEDED | FAILED']
  payload_meta jsonb
  result_payload jsonb
  error_message text
  execution_time_ms integer [not null, default: 0]
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]
}

// Intra-schema foreign keys only
Ref: auth.refresh_tokens.user_id > auth.users.id [delete: cascade]
Ref: commerce.shop_payouts.shop_id > commerce.shops.id [delete: cascade]
Ref: measurement.measurements.input_id > measurement.biometric_inputs.id [delete: cascade]
Ref: measurement.mesh_parameters.measurement_id - measurement.measurements.id [delete: cascade]
```
