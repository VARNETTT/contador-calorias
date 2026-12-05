begin;
alter table public.ct_catalog_products drop constraint if exists ct_catalog_products_source_check;
alter table public.ct_catalog_products add constraint ct_catalog_products_source_check check (source in ('open_food_facts','user_contribution'));
alter table public.ct_catalog_products enable row level security;
revoke all on public.ct_catalog_products from public, anon, authenticated;
grant select, insert on public.ct_catalog_products to service_role;
-- Existing rows are retained; no public update or delete access.
commit;
