-- Migration: referensi nota (bukti transaksi) di Google Drive.
-- JANGAN dijalankan otomatis. Jalankan manual di Supabase SQL Editor SEBELUM men-deploy kode baru
-- (admin.html memilih kolom nota_* sehingga kolom harus ada lebih dulu).
-- RLS & grant tidak diubah: policy transactions yang ada (public read, admin write) otomatis mencakup kolom baru.

alter table public.transactions
    add column if not exists nota_drive_file_id text,
    add column if not exists nota_drive_url text,
    add column if not exists nota_file_name text,
    add column if not exists nota_mime_type text,
    add column if not exists nota_size_bytes integer,
    add column if not exists nota_uploaded_at timestamptz;

do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'transactions_nota_all_or_none') then
        alter table public.transactions add constraint transactions_nota_all_or_none check (
            (nota_drive_file_id is null
                and nota_drive_url is null and nota_file_name is null
                and nota_mime_type is null and nota_size_bytes is null and nota_uploaded_at is null)
            or
            (nota_drive_file_id is not null
                and nota_mime_type is not null and nota_file_name is not null)
        );
    end if;
    if not exists (select 1 from pg_constraint where conname = 'transactions_nota_mime_allowed') then
        alter table public.transactions add constraint transactions_nota_mime_allowed check (
            nota_mime_type is null or nota_mime_type in ('image/jpeg', 'image/png', 'image/webp')
        );
    end if;
    if not exists (select 1 from pg_constraint where conname = 'transactions_nota_size_valid') then
        alter table public.transactions add constraint transactions_nota_size_valid check (
            nota_size_bytes is null or (nota_size_bytes > 0 and nota_size_bytes <= 4194304)
        );
    end if;
end $$;

-- Satu file Drive hanya boleh dirujuk satu transaksi.
create unique index if not exists transactions_nota_drive_file_id_key
    on public.transactions (nota_drive_file_id)
    where nota_drive_file_id is not null;
