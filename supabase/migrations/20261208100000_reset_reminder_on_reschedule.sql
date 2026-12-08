-- Resetear notificacion_recordatorio_enviada automáticamente cuando se reprograma una cita
-- (cambia fecha/hora de inicio, cambia especialista, o pasa de Cancelada/otro estado a Programada)

CREATE OR REPLACE FUNCTION public.fn_reset_reminder_on_reschedule()
RETURNS TRIGGER AS $$
BEGIN
  IF (
    OLD.start_time IS DISTINCT FROM NEW.start_time
    OR OLD.therapist_id IS DISTINCT FROM NEW.therapist_id
    OR (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'Programada')
  ) THEN
    NEW.notificacion_recordatorio_enviada := FALSE;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_reset_reminder_on_reschedule ON public.appointments;

CREATE TRIGGER trg_reset_reminder_on_reschedule
BEFORE UPDATE ON public.appointments
FOR EACH ROW
EXECUTE FUNCTION public.fn_reset_reminder_on_reschedule();
