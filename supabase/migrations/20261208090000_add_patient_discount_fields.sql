-- Añadir configuración de descuentos y tarifas especiales por paciente (gestionable solo por Admin)
ALTER TABLE public.patients
ADD COLUMN IF NOT EXISTS discount_type text DEFAULT NULL
    CHECK (discount_type IS NULL OR discount_type IN ('percentage', 'fixed', 'fixed_price')),
ADD COLUMN IF NOT EXISTS discount_value numeric(10, 2) DEFAULT NULL,
ADD COLUMN IF NOT EXISTS discount_reason text DEFAULT NULL,
ADD COLUMN IF NOT EXISTS discount_excluded_service_ids text[] DEFAULT '{}';

COMMENT ON COLUMN public.patients.discount_type IS 'Tipo de descuento: percentage (%), fixed (-€ sobre tarifa), fixed_price (€ fijo por sesión)';
COMMENT ON COLUMN public.patients.discount_value IS 'Valor numérico del descuento (% o € según discount_type)';
COMMENT ON COLUMN public.patients.discount_reason IS 'Motivo o etiqueta del descuento (ej. Hermanos, Familia numerosa, Acuerdo Dirección)';
COMMENT ON COLUMN public.patients.discount_excluded_service_ids IS 'IDs de clinical_services excluidos del descuento (ej. talleres, valoraciones, grupales)';
