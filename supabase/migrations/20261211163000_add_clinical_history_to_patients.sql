-- Añadir columna estructurada para guardar los datos del formulario de Historia Clínica del paciente
ALTER TABLE public.patients
ADD COLUMN IF NOT EXISTS clinical_history jsonb DEFAULT NULL;

COMMENT ON COLUMN public.patients.clinical_history IS 'Datos del formulario de Historia Clínica (entrevistador, motivo de consulta, antecedentes, valoración, impresión diagnóstica, evolución, alta, etc.)';
