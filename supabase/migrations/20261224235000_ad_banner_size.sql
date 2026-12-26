-- Per-ad banner size: Square / Wide / Tall / Custom width:height ratio.
alter table public.ad_banners
  add column if not exists banner_size text not null default 'square'
    check (banner_size in ('square','wide','tall','custom')),
  add column if not exists banner_width numeric,
  add column if not exists banner_height numeric;

comment on column public.ad_banners.banner_size is 'square=1:1, wide=16:9, tall=3:4, custom=banner_width:banner_height ratio';
