-- Metadata only. No business rows, passwords, function bodies, policies, or defaults.
BEGIN READ ONLY;
WITH app_schema AS (
 SELECT oid,nspname FROM pg_catalog.pg_namespace
 WHERE nspname='public' OR nspname LIKE '%\_internal' ESCAPE '\'
), tables AS (
 SELECT n.nspname,c.relname,c.relrowsecurity FROM pg_catalog.pg_class c JOIN app_schema n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p')
), columns AS (
 SELECT c.table_schema,c.table_name,c.column_name,c.data_type,c.udt_name,c.is_nullable,c.numeric_precision,c.numeric_scale,c.character_maximum_length,c.datetime_precision
 FROM information_schema.columns c JOIN app_schema s ON s.nspname=c.table_schema
 WHERE c.table_name IN ('pengguna','penugasan','outlet','kategori_menu','menu','varian_menu','sesi_kas','transaksi','item_transaksi','biaya_outlet','laporan_bulanan','laporan_internal','stok_outlet')
), numbers AS (
 SELECT c.table_schema,c.table_name,c.column_name,c.data_type,c.numeric_precision,c.numeric_scale
 FROM information_schema.columns c JOIN app_schema s ON s.nspname=c.table_schema
 WHERE c.data_type IN ('numeric','real','double precision')
)
SELECT jsonb_build_object(
 'version',1,
 'tables',(SELECT coalesce(jsonb_agg(jsonb_build_array(nspname,relname,relrowsecurity) ORDER BY nspname,relname),'[]') FROM tables),
 'core_columns',(SELECT coalesce(jsonb_agg(jsonb_build_array(table_schema,table_name,column_name,data_type,udt_name,is_nullable,numeric_precision,numeric_scale,character_maximum_length,datetime_precision) ORDER BY table_schema,table_name,column_name),'[]') FROM columns),
 'numeric_columns',(SELECT coalesce(jsonb_agg(jsonb_build_array(table_schema,table_name,column_name,data_type,numeric_precision,numeric_scale) ORDER BY table_schema,table_name,column_name),'[]') FROM numbers),
 'functions',(SELECT coalesce(jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_catalog.pg_get_function_identity_arguments(p.oid),pg_catalog.pg_get_function_result(p.oid),p.prosecdef) ORDER BY n.nspname,p.proname,p.oid),'[]') FROM pg_catalog.pg_proc p JOIN app_schema n ON n.oid=p.pronamespace WHERE p.prokind='f')
) AS metadata;
ROLLBACK;
