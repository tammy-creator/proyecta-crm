import { type Patient, type PatientDiscountType } from './types';

export interface DiscountCalculationResult {
    basePrice: number;
    finalPrice: number;
    discountApplied: boolean;
    excluded: boolean;
    savedAmount: number;
    badgeLabel: string;
    detailLabel: string;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Comprueba si un paciente tiene un descuento configurado y activo.
 */
export const hasActiveDiscount = (patient?: Partial<Patient> | null): boolean => {
    if (!patient || !patient.discountType) return false;
    const val = Number(patient.discountValue);
    if (isNaN(val)) return false;
    if (patient.discountType === 'fixed_price') return val >= 0;
    return val > 0;
};

/**
 * Comprueba si un servicio clínico está excluido del descuento de este paciente.
 */
export const isServiceExcludedFromDiscount = (
    patient?: Partial<Patient> | null,
    serviceId?: string | null,
    serviceName?: string | null
): boolean => {
    if (!patient) return false;
    const excludedIds = patient.discountExcludedServiceIds || [];
    if (serviceId && excludedIds.includes(serviceId)) {
        return true;
    }
    // Excluir por nombre si el ID no vino pero coincide con un servicio excluido o taller/curso explícito marcado por nombre
    if (serviceName) {
        const norm = serviceName.toLowerCase();
        if (excludedIds.includes(`name:${norm}`)) {
            return true;
        }
    }
    return false;
};

/**
 * Formatea una etiqueta corta del descuento para badges (ej. "-10%", "-5€", "Tarifa 35€").
 */
export const formatDiscountBadge = (patient?: Partial<Patient> | null): string => {
    if (!hasActiveDiscount(patient)) return '';
    const val = Number(patient!.discountValue);
    const valStr = Number.isInteger(val) ? String(val) : val.toFixed(2).replace('.', ',');
    switch (patient!.discountType as PatientDiscountType) {
        case 'percentage':
            return `-${valStr}%`;
        case 'fixed':
            return `-${valStr}€`;
        case 'fixed_price':
            return `${valStr}€/ses`;
        default:
            return '';
    }
};

/**
 * Formatea un texto descriptivo completo para tooltips y avisos.
 */
export const formatDiscountDescription = (patient?: Partial<Patient> | null): string => {
    if (!hasActiveDiscount(patient)) return '';
    const badge = formatDiscountBadge(patient);
    const reason = patient?.discountReason?.trim();
    if (patient?.discountType === 'fixed_price') {
        return reason ? `Tarifa especial ${badge} (${reason})` : `Tarifa especial ${badge}`;
    }
    return reason ? `Descuento ${badge} (${reason})` : `Descuento ${badge}`;
};

/**
 * Calcula el precio final de una sesión aplicando el descuento del paciente si corresponde.
 */
export const calculateDiscountedPrice = (
    basePrice: number,
    patient?: Partial<Patient> | null,
    serviceId?: string | null,
    serviceName?: string | null
): DiscountCalculationResult => {
    const cleanBase = round2(Math.max(0, Number(basePrice) || 0));

    if (!hasActiveDiscount(patient)) {
        return {
            basePrice: cleanBase,
            finalPrice: cleanBase,
            discountApplied: false,
            excluded: false,
            savedAmount: 0,
            badgeLabel: '',
            detailLabel: ''
        };
    }

    const badgeLabel = formatDiscountBadge(patient);
    const desc = formatDiscountDescription(patient);

    if (isServiceExcludedFromDiscount(patient, serviceId, serviceName)) {
        return {
            basePrice: cleanBase,
            finalPrice: cleanBase,
            discountApplied: false,
            excluded: true,
            savedAmount: 0,
            badgeLabel,
            detailLabel: `${desc} · Excluido en este servicio`
        };
    }

    const val = Number(patient!.discountValue);
    let finalPrice = cleanBase;

    if (patient!.discountType === 'percentage') {
        const clampedPct = Math.min(100, Math.max(0, val));
        finalPrice = round2(cleanBase * (1 - clampedPct / 100));
    } else if (patient!.discountType === 'fixed') {
        finalPrice = round2(Math.max(0, cleanBase - val));
    } else if (patient!.discountType === 'fixed_price') {
        finalPrice = round2(Math.max(0, val));
    }

    const savedAmount = round2(cleanBase - finalPrice);

    return {
        basePrice: cleanBase,
        finalPrice,
        discountApplied: finalPrice !== cleanBase,
        excluded: false,
        savedAmount,
        badgeLabel,
        detailLabel: `${desc} · Base ${cleanBase}€ → ${finalPrice}€`
    };
};

/**
 * Detecta si un servicio debería sugerirse como excluido por defecto al activar un descuento nuevo
 * (cursos, talleres, campus).
 */
export const isDefaultExcludedServiceName = (serviceName: string): boolean => {
    const norm = (serviceName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return norm.includes('curso') || norm.includes('taller') || norm.includes('campus');
};
