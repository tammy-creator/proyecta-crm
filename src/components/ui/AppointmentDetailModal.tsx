import React, { useState, useEffect } from 'react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { X, User, Clock, AlertTriangle, FileText, DollarSign, Calendar, MessageCircle, Send } from 'lucide-react';
import { type Appointment } from '../../modules/calendar/types';
import { sendAppointmentWhatsAppReminder } from '../../modules/calendar/service';

interface AppointmentDetailModalProps {
    appointment: Appointment | null;
    isOpen: boolean;
    onClose: () => void;
}

const AppointmentDetailModal: React.FC<AppointmentDetailModalProps> = ({ appointment, isOpen, onClose }) => {
    const [isSendingReminder, setIsSendingReminder] = useState(false);
    const [reminderSent, setReminderSent] = useState(false);
    const [reminderFeedback, setReminderFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        setReminderSent(Boolean(appointment?.notificacionRecordatorioEnviada));
        setReminderFeedback(null);
        setIsSendingReminder(false);
    }, [appointment?.id, appointment?.notificacionRecordatorioEnviada, isOpen]);

    if (!isOpen || !appointment) return null;

    const apptDate = parseISO(appointment.start);
    const dateStr = format(apptDate, "EEEE, d 'de' MMMM 'de' yyyy", { locale: es });
    const startTime = format(apptDate, 'HH:mm');
    const endTime = format(parseISO(appointment.end), 'HH:mm');

    const canSendReminder = Boolean(
        appointment.id &&
        appointment.patientId &&
        appointment.status !== 'Bloqueada' &&
        appointment.status !== 'Cancelada'
    );

    const handleSendReminder = async () => {
        if (!appointment.id || isSendingReminder) return;
        setIsSendingReminder(true);
        setReminderFeedback(null);
        try {
            const res = await sendAppointmentWhatsAppReminder(appointment.id);
            if (res.ok) {
                setReminderSent(true);
                const phoneDisplay = res.phone ? res.phone.replace(/^34/, '') : '';
                setReminderFeedback({
                    type: 'success',
                    text: phoneDisplay
                        ? `Recordatorio enviado por WhatsApp al ${phoneDisplay}.`
                        : 'Recordatorio enviado por WhatsApp correctamente.'
                });
            } else {
                setReminderFeedback({
                    type: 'error',
                    text: res.error || 'No se pudo enviar el recordatorio por WhatsApp.'
                });
            }
        } catch (err: any) {
            setReminderFeedback({
                type: 'error',
                text: err?.message || 'Error al enviar el recordatorio.'
            });
        } finally {
            setIsSendingReminder(false);
        }
    };

    return (
        <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: '500px' }}>
                <div className="modal-header">
                    <h3>Detalles de la Cita</h3>
                    <button className="btn-icon-round" onClick={onClose}><X size={20} /></button>
                </div>

                <div className="modal-form">
                    <div className="form-group">
                        <label className="flex items-center gap-2">
                            <User size={14} className="text-secondary" /> Paciente
                        </label>
                        <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 font-medium">
                            {appointment.patientName}
                        </div>
                    </div>

                    <div className="form-group">
                        <label className="flex items-center gap-2">
                            <User size={14} className="text-secondary" /> Terapeuta
                        </label>
                        <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                            {appointment.therapistName}
                        </div>
                    </div>

                    <div className="flex gap-4">
                        <div className="form-group flex-1">
                            <label className="flex items-center gap-2"><Calendar size={14} className="text-secondary" /> Fecha</label>
                            <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                                {dateStr}
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-4">
                        <div className="form-group flex-1">
                            <label className="flex items-center gap-2"><Clock size={14} className="text-secondary" /> Hora Inicio</label>
                            <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 text-center">
                                {startTime}
                            </div>
                        </div>
                        <div className="form-group flex-1">
                            <label className="flex items-center gap-2"><Clock size={14} className="text-secondary" /> Hora Fin</label>
                            <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 text-center">
                                {endTime}
                            </div>
                        </div>
                    </div>

                    <div className="form-group">
                        <label className="flex items-center gap-2">Servicio Clínico</label>
                        <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                            {appointment.type}
                        </div>
                    </div>

                    <div className="form-group">
                        <label className="flex items-center gap-2">Estado</label>
                        <div className={`p-3 rounded-lg border font-bold text-center ${appointment.status === 'Cobrada' ? 'bg-green-50 border-green-200 text-green-700' :
                                appointment.status === 'En Sesión' ? 'bg-orange-50 border-orange-200 text-orange-700' :
                                    appointment.status === 'Cancelada' ? 'bg-red-50 border-red-200 text-red-700' :
                                        'bg-blue-50 border-blue-200 text-blue-700'
                            }`}>
                            {appointment.status}
                        </div>
                    </div>

                    {appointment.status === 'Cancelada' && appointment.cancellationReason && (
                        <div className="form-group">
                            <label className="flex items-center gap-2"><AlertTriangle size={14} className="text-danger" /> Motivo de Cancelación</label>
                            <div className="p-3 bg-red-50 rounded-lg border border-red-100 text-red-700 italic">
                                {appointment.cancellationReason}
                            </div>
                        </div>
                    )}

                    {appointment.sessionDiary && (
                        <div className="form-group">
                            <label className="flex items-center gap-2">
                                <FileText size={14} className="text-secondary" /> Diario de Sesión
                            </label>
                            <div className="p-3 bg-blue-50/30 rounded-lg border border-blue-100 whitespace-pre-wrap italic text-sm">
                                {appointment.sessionDiary}
                            </div>
                        </div>
                    )}

                    {appointment.notes && (
                        <div className="form-group">
                            <label className="flex items-center gap-2">
                                <FileText size={14} className="text-amber-600" /> Notas de la Cita / Estado de Terapia
                            </label>
                            <div className="p-3 bg-amber-50/60 rounded-lg border border-amber-200 whitespace-pre-wrap italic text-sm text-amber-950">
                                {appointment.notes}
                            </div>
                        </div>
                    )}

                    <div className="form-group">
                        <label className="flex items-center gap-2">
                            <DollarSign size={14} className="text-secondary" /> Pago
                        </label>
                        <div className={`p-3 rounded-lg border flex items-center gap-2 ${appointment.isPaid ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
                            {appointment.isPaid ? (
                                <>✅ Confirmado</>
                            ) : (
                                <>❌ Pendiente de cobro</>
                            )}
                        </div>
                    </div>

                    {canSendReminder && (
                        <div className="form-group">
                            <label className="flex items-center gap-2">
                                <MessageCircle size={14} className="text-emerald-600" /> Recordatorio WhatsApp
                            </label>
                            <div
                                className="p-3 rounded-lg border flex items-center justify-between gap-2 flex-wrap"
                                style={{
                                    backgroundColor: reminderSent ? '#f0fdf4' : '#f8fafc',
                                    borderColor: reminderSent ? '#bbf7d0' : '#e2e8f0'
                                }}
                            >
                                <span
                                    className="text-xs font-bold"
                                    style={{ color: reminderSent ? '#166534' : '#92400e' }}
                                >
                                    {reminderSent ? '✅ Enviado' : '⏳ Pendiente de envío'}
                                </span>
                                <button
                                    type="button"
                                    onClick={handleSendReminder}
                                    disabled={isSendingReminder}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '0.4rem 0.75rem',
                                        borderRadius: '8px',
                                        fontSize: '0.78rem',
                                        fontWeight: 700,
                                        cursor: isSendingReminder ? 'not-allowed' : 'pointer',
                                        opacity: isSendingReminder ? 0.65 : 1,
                                        border: reminderSent ? '1px solid #86efac' : '1px solid #16a34a',
                                        backgroundColor: reminderSent ? '#ffffff' : '#16a34a',
                                        color: reminderSent ? '#15803d' : '#ffffff'
                                    }}
                                >
                                    <Send size={13} />
                                    <span>{isSendingReminder ? 'Enviando...' : (reminderSent ? 'Reenviar WhatsApp' : 'Enviar ahora')}</span>
                                </button>
                            </div>
                            {reminderFeedback && (
                                <p
                                    className="text-xs mt-1.5 mb-0 font-medium"
                                    style={{ color: reminderFeedback.type === 'success' ? '#15803d' : '#b91c1c' }}
                                >
                                    {reminderFeedback.text}
                                </p>
                            )}
                        </div>
                    )}
                </div>

                <div className="modal-footer">
                    <button className="btn-secondary w-full" onClick={onClose}>Cerrar</button>
                </div>
            </div>
        </div>
    );
};

export default AppointmentDetailModal;
