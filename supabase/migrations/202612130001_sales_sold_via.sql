-- Add an optional "Sold via" channel to sales, and let record_sale save it.
--
-- Runs in ONE transaction: if any statement fails, nothing is changed.
-- Migrations 001, 002 and 003 must already be applied.
--
-- Deploy order: apply this migration first, then deploy the frontend that
-- sends p_sold_via. The new parameter has a default, so the current
-- frontend keeps working once this is applied.
--
-- Optional pre-check: this file rebuilds record_sale from the version in
-- migration 003. If the function was ever edited directly in the Supabase
-- dashboard, compare it with migration 003 before applying:
--   select pg_get_functiondef(
--     'public.record_sale(bigint, integer, numeric, uuid, text, boolean)'::regprocedure
--   );

begin;

-- Fail fast instead of waiting behind a long-running lock.
set local lock_timeout = '5s';

alter table public.sales
  add column if not exists sold_via text
  constraint sales_sold_via_check
  check (sold_via in ('marketplace', 'messenger', 'in_person', 'other'));

comment on column public.sales.sold_via is
  'Sales channel: marketplace, messenger, in_person or other. Null when not recorded.';

-- Replace the 6-parameter version rather than overloading it: two versions
-- would make the existing named-argument calls ambiguous.
drop function if exists public.record_sale(bigint, integer, numeric, uuid, text, boolean);

create or replace function public.record_sale(
  p_product_id bigint,
  p_quantity integer,
  p_unit_price numeric,
  p_variant_id uuid default null,
  p_note text default null,
  p_use_reserved_stock boolean default false,
  p_sold_via text default null
)
returns table (
  sale_id uuid,
  product_id bigint,
  variant_id uuid,
  remaining_product_stock integer,
  remaining_variant_stock integer,
  effective_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  locked_product public.products%rowtype;
  locked_variant public.product_variants%rowtype;
  inserted_sale_id uuid;
  current_product_stock integer;
  current_product_reserved integer;
  normalized_sold_via text;
begin
  if not public.is_lovelyn_admin() then
    raise exception 'Unauthorized sale request'
      using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Sale quantity must be at least 1';
  end if;

  if p_unit_price is null or p_unit_price < 0 then
    raise exception 'Sale price must be 0 or higher';
  end if;

  -- Blank means "not recorded". The column's check constraint enforces the
  -- same list; this gives a readable message instead of a constraint error.
  normalized_sold_via := nullif(btrim(coalesce(p_sold_via, '')), '');

  if normalized_sold_via is not null
    and normalized_sold_via not in ('marketplace', 'messenger', 'in_person', 'other') then
    raise exception 'Sold via must be marketplace, messenger, in_person or other';
  end if;

  select product.*
  into locked_product
  from public.products as product
  where product.id = p_product_id
  for update;

  if not found then
    raise exception 'Product not found';
  end if;

  if locked_product.has_variants then
    if p_variant_id is null then
      raise exception 'Choose an in-stock variant before recording this sale';
    end if;

    select variant.*
    into locked_variant
    from public.product_variants as variant
    where variant.id = p_variant_id
      and variant.product_id = locked_product.id
      and variant.is_active = true
    for update;

    if not found then
      raise exception 'The selected variant is unavailable';
    end if;

    if p_use_reserved_stock then
      if locked_variant.reserved_quantity < p_quantity then
        raise exception 'Not enough reserved stock is available for the selected variant';
      end if;
    elsif locked_variant.stock - locked_variant.reserved_quantity < p_quantity then
      raise exception 'Not enough unreserved stock is available for the selected variant';
    end if;

    update public.product_variants as variant
    set stock = variant.stock - p_quantity,
        reserved_quantity = variant.reserved_quantity - case
          when p_use_reserved_stock then p_quantity
          else 0
        end
    where variant.id = locked_variant.id;
  else
    if p_variant_id is not null then
      raise exception 'This product does not use variants';
    end if;

    if p_use_reserved_stock then
      if locked_product.reserved_quantity < p_quantity then
        raise exception 'Not enough reserved stock is available for this product';
      end if;
    elsif locked_product.stock - locked_product.reserved_quantity < p_quantity then
      raise exception 'Not enough unreserved stock is available for this product';
    end if;

    update public.products as product
    set stock = product.stock - p_quantity,
        reserved_quantity = product.reserved_quantity - case
          when p_use_reserved_stock then p_quantity
          else 0
        end,
        status = case
          when product.status = 'sold' then 'available'
          else product.status
        end
    where product.id = locked_product.id;
  end if;

  select product.stock, product.reserved_quantity
  into current_product_stock, current_product_reserved
  from public.products as product
  where product.id = locked_product.id;

  insert into public.sales (
    product_id,
    variant_id,
    product_name,
    variant_label,
    quantity,
    unit_price,
    note,
    used_reserved_stock,
    sold_via
  )
  values (
    locked_product.id,
    p_variant_id,
    locked_product.name,
    case
      when locked_product.has_variants then locked_variant.label
      else null
    end,
    p_quantity,
    p_unit_price,
    nullif(btrim(coalesce(p_note, '')), ''),
    p_use_reserved_stock,
    normalized_sold_via
  )
  returning id into inserted_sale_id;

  return query
  select
    inserted_sale_id,
    locked_product.id,
    p_variant_id,
    current_product_stock,
    case
      when locked_product.has_variants then (
        select variant.stock
        from public.product_variants as variant
        where variant.id = p_variant_id
      )
      else null
    end,
    case
      when locked_product.status = 'reserved' then 'reserved'
      when current_product_stock = 0 then 'sold_out'
      when current_product_stock - current_product_reserved = 0 then 'reserved'
      else 'available'
    end;
end;
$$;

revoke all on function public.record_sale(bigint, integer, numeric, uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.record_sale(bigint, integer, numeric, uuid, text, boolean, text) to authenticated;

-- Ask the Supabase API to pick up the new signature straight away.
notify pgrst, 'reload schema';

commit;

-- CHECK (read-only; run after the migration). Expect one row:
--   signature            record_sale(bigint,integer,numeric,uuid,text,boolean,text)
--   has_sold_via_param   true
--   sold_via_column      true
--   admin_can_execute    true
--   anon_can_execute     false
select
  p.oid::regprocedure as signature,
  pg_get_function_arguments(p.oid) like '%p_sold_via text DEFAULT NULL%' as has_sold_via_param,
  exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'sales'
      and column_name = 'sold_via'
  ) as sold_via_column,
  has_function_privilege('authenticated', p.oid, 'execute') as admin_can_execute,
  has_function_privilege('anon', p.oid, 'execute') as anon_can_execute
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'record_sale';
