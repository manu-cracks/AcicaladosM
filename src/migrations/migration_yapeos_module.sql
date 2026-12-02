-- Tabla principal de Yapeos capturados en tiempo real
CREATE TABLE IF NOT EXISTS public.yapeos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha_hora timestamptz NOT NULL DEFAULT now(),
  fecha_lima date GENERATED ALWAYS AS ((fecha_hora AT TIME ZONE 'America/Lima')::date) STORED,
  pagador text NOT NULL,
  monto numeric(10, 2) NOT NULL CHECK (monto > 0),
  codigo_seguridad text NOT NULL DEFAULT '',
  celular_receptor text NOT NULL,
  dedupe_key text UNIQUE,
  mensaje_original text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_yapeos_fecha_lima_hora ON public.yapeos (fecha_lima DESC, fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_yapeos_celular_receptor ON public.yapeos (celular_receptor);
CREATE INDEX IF NOT EXISTS idx_yapeos_codigo_seguridad ON public.yapeos (codigo_seguridad);

ALTER TABLE public.yapeos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.yapeos FROM anon;
GRANT SELECT, DELETE ON public.yapeos TO authenticated;

DROP POLICY IF EXISTS "yapeos_select_staff" ON public.yapeos;
CREATE POLICY "yapeos_select_staff" ON public.yapeos
  FOR SELECT
  TO authenticated
  USING (
    (select public.get_user_role()) IN ('admin', 'recepcionista')
  );

DROP POLICY IF EXISTS "yapeos_delete_admin" ON public.yapeos;
CREATE POLICY "yapeos_delete_admin" ON public.yapeos
  FOR DELETE
  TO authenticated
  USING (
    (select public.get_user_role()) = 'admin'
  );

-- Tabla de dispositivos receptores autorizados (APK Android)
CREATE TABLE IF NOT EXISTS public.yape_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL DEFAULT 'Celular Principal Caja',
  celular_receptor text NOT NULL DEFAULT '991044301',
  api_key text NOT NULL UNIQUE DEFAULT encode(extensions.gen_random_bytes(24), 'hex'),
  active boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.yape_devices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.yape_devices FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.yape_devices TO authenticated;

DROP POLICY IF EXISTS "yape_devices_admin_all" ON public.yape_devices;
CREATE POLICY "yape_devices_admin_all" ON public.yape_devices
  FOR ALL
  TO authenticated
  USING ((select public.get_user_role()) = 'admin')
  WITH CHECK ((select public.get_user_role()) = 'admin');

INSERT INTO public.yape_devices (label, celular_receptor)
SELECT 'Celular Principal Caja', '991044301'
WHERE NOT EXISTS (SELECT 1 FROM public.yape_devices);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'yapeos'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.yapeos;
  END IF;
END $$;
