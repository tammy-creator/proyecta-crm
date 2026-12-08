-- Tabla para el tablón de notas y tareas entre Dirección y Administración en el Dashboard de Admin

CREATE TABLE IF NOT EXISTS public.admin_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IN_PROGRESS', 'BLOCKED', 'DONE')),
    priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('URGENT', 'HIGH', 'NORMAL', 'LOW')),
    category text NOT NULL DEFAULT 'Administración',
    created_by text NOT NULL DEFAULT 'Dirección',
    assigned_to text DEFAULT 'Administración',
    patient_name text,
    due_date date,
    is_pinned boolean NOT NULL DEFAULT false,
    resolution_report text NOT NULL DEFAULT '',
    resolved_by text,
    resolved_at timestamptz,
    updates jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_notes_status ON public.admin_notes(status);
CREATE INDEX IF NOT EXISTS idx_admin_notes_priority ON public.admin_notes(priority);
CREATE INDEX IF NOT EXISTS idx_admin_notes_pinned_created ON public.admin_notes(is_pinned DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_notes_due_date ON public.admin_notes(due_date);

-- Habilitar Row Level Security (RLS)
ALTER TABLE public.admin_notes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'admin_notes' AND policyname = 'Permitir gestión de admin_notes'
    ) THEN
        CREATE POLICY "Permitir gestión de admin_notes"
        ON public.admin_notes
        FOR ALL
        USING (true)
        WITH CHECK (true);
    END IF;
END $$;

-- Habilitar sincronización en tiempo real (Supabase Realtime) si la publicación existe
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_notes;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;
