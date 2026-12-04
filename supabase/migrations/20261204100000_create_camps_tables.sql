-- Tablas para la gestión de Campus (Navidad, Semana Santa, Verano, Talleres) y sus cobros vinculados a Facturación

CREATE TABLE IF NOT EXISTS public.camps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    description text,
    dates text[] NOT NULL DEFAULT '{}', -- Array ordenado de fechas 'YYYY-MM-DD'
    daily_price numeric(10, 2) NOT NULL DEFAULT 0,
    full_price numeric(10, 2) NOT NULL DEFAULT 0,
    max_capacity integer,
    status text NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo', 'Cerrado', 'Archivado')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.camp_enrollments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    camp_id uuid NOT NULL REFERENCES public.camps(id) ON DELETE CASCADE,
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
    patient_name text NOT NULL,
    selected_dates text[] NOT NULL DEFAULT '{}',
    total_amount numeric(10, 2) NOT NULL DEFAULT 0,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT camp_enrollments_unique_patient UNIQUE (camp_id, patient_id)
);

CREATE TABLE IF NOT EXISTS public.camp_payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id uuid NOT NULL REFERENCES public.camp_enrollments(id) ON DELETE CASCADE,
    transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
    amount numeric(10, 2) NOT NULL CHECK (amount > 0),
    method text NOT NULL,
    payment_date timestamptz NOT NULL DEFAULT now(),
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_camp_enrollments_camp_id ON public.camp_enrollments(camp_id);
CREATE INDEX IF NOT EXISTS idx_camp_enrollments_patient_id ON public.camp_enrollments(patient_id);
CREATE INDEX IF NOT EXISTS idx_camp_payments_enrollment_id ON public.camp_payments(enrollment_id);
CREATE INDEX IF NOT EXISTS idx_camp_payments_transaction_id ON public.camp_payments(transaction_id);

-- Habilitar Row Level Security (RLS)
ALTER TABLE public.camps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.camp_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.camp_payments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'camps' AND policyname = 'Permitir gestión de camps'
    ) THEN
        CREATE POLICY "Permitir gestión de camps"
        ON public.camps
        FOR ALL
        USING (true)
        WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'camp_enrollments' AND policyname = 'Permitir gestión de camp_enrollments'
    ) THEN
        CREATE POLICY "Permitir gestión de camp_enrollments"
        ON public.camp_enrollments
        FOR ALL
        USING (true)
        WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'camp_payments' AND policyname = 'Permitir gestión de camp_payments'
    ) THEN
        CREATE POLICY "Permitir gestión de camp_payments"
        ON public.camp_payments
        FOR ALL
        USING (true)
        WITH CHECK (true);
    END IF;
END $$;

-- Campus inicial de Navidad preconfigurado con los días 23-24 dic y 4-5-7-8 ene
INSERT INTO public.camps (name, description, dates, daily_price, full_price, status)
SELECT
    'Campus de Navidad 2026/27',
    'Campus de Navidad (23 y 24 de diciembre · 4, 5, 7 y 8 de enero)',
    ARRAY['2026-12-23', '2026-12-24', '2027-01-04', '2027-01-05', '2027-01-07', '2027-01-08'],
    0,
    0,
    'Activo'
WHERE NOT EXISTS (
    SELECT 1 FROM public.camps WHERE name = 'Campus de Navidad 2026/27'
);
