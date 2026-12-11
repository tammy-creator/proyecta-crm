import React, { useCallback, useMemo, useState } from 'react';
import {
    Calculator,
    TrendingUp,
    AlertTriangle,
    CheckCircle2,
    Scale,
    Euro,
    Sliders,
    Info,
    Sparkles,
    ShieldAlert,
    ArrowUpRight,
    Clock,
    Layers
} from 'lucide-react';
import {
    ResponsiveContainer,
    ComposedChart,
    Bar,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ReferenceLine
} from 'recharts';
import { type TherapyCostStudyData } from './types';

interface Props {
    study: TherapyCostStudyData;
    startYear: number;
}

const PRESET_RATES = [42, 43, 44, 45, 46];
const CHURN_PRESETS = [
    { value: 0, label: '0% (Sin bajas)' },
    { value: 3, label: '3% (Conservador)' },
    { value: 5, label: '5% (Prudente)' },
    { value: 8, label: '8% (Estrés)' }
];

// Factores de equivalencia estacional basados en el histórico real del centro:
// Ene-Sep (9 meses): 7 meses lectivos (100%) + Jul/Ago verano (~50% cada uno) = 8,0 meses equivalentes
const JAN_TO_SEP_EQ_MONTHS = 8.0;
// Año completo (12 meses): 9 meses lectivos + Dic festivos (~85%) + Jul/Ago (~50%) ≈ 10,5 meses equivalentes (conservador)
const ANNUAL_EQ_MONTHS = 10.5;

export const TherapyCostStudy: React.FC<Props> = ({ study, startYear }) => {
    const [targetRate, setTargetRate] = useState<number>(44);
    const [includeDiscounted, setIncludeDiscounted] = useState<boolean>(true);
    const [expectedChurnPct, setExpectedChurnPct] = useState<number>(0);

    const formatCurrency = (val: number, decimals: number = 2) => {
        return new Intl.NumberFormat('es-ES', {
            style: 'currency',
            currency: 'EUR',
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        }).format(val);
    };

    const formatNumber = (val: number, decimals: number = 1) => {
        return new Intl.NumberFormat('es-ES', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        }).format(val);
    };

    // Función pura de simulación para cualquier tarifa propuesta
    const simulateScenario = useCallback((newRate: number, churnPct: number, applyToDiscounted: boolean) => {
        const baseRate = study.standardRate; // 40€
        const delta = newRate - baseRate;
        const pctIncrease = baseRate > 0 ? Math.round((delta / baseRate) * 1000) / 10 : 0;
        const retention = Math.max(0, 1 - churnPct / 100);

        const stdSessions = study.avgMonthlyStandard40Sessions;
        const discSessions = applyToDiscounted ? study.avgMonthlyDiscountedSessions : 0;
        const avgDiscountFactor = 0.9; // Media real (~36€ sobre 40€ = 10% dto)

        const currentMonthlyAffectedRev = (stdSessions * baseRate) + (discSessions * baseRate * avgDiscountFactor);
        const newMonthlyAffectedRev = (stdSessions * retention * newRate) + (discSessions * retention * newRate * avgDiscountFactor);

        const monthlyGrossExtra = (stdSessions * delta) + (discSessions * delta * avgDiscountFactor);
        const monthlyNetExtra = newMonthlyAffectedRev - currentMonthlyAffectedRev;

        const janToSepImpact = monthlyNetExtra * JAN_TO_SEP_EQ_MONTHS;
        const annualImpact = monthlyNetExtra * ANNUAL_EQ_MONTHS;

        const newMarginPerHour = newRate - study.costPerHour;
        const newMarginPercent = newRate > 0 ? Math.round((newMarginPerHour / newRate) * 1000) / 10 : 0;
        const newMarginPerSession = newRate - study.costPerSession;
        const newMarginSessionPercent = newRate > 0 ? Math.round((newMarginPerSession / newRate) * 1000) / 10 : 0;

        const newBreakEvenHours = newRate > 0 ? Math.round((study.avgMonthlyExpenses / newRate) * 10) / 10 : 0;
        const hoursSavedBreakEven = Math.round((study.breakEvenHoursAt40 - newBreakEvenHours) * 10) / 10;

        // % máximo de sesiones que se podrían perder manteniendo exactamente la misma facturación actual
        const maxChurnTolerancePct = newRate > baseRate
            ? Math.round(((newRate - baseRate) / newRate) * 1000) / 10
            : 0;

        return {
            newRate,
            delta,
            pctIncrease,
            monthlyGrossExtra: Math.round(monthlyGrossExtra),
            monthlyNetExtra: Math.round(monthlyNetExtra),
            janToSepImpact: Math.round(janToSepImpact),
            annualImpact: Math.round(annualImpact),
            newMarginPerHour: Math.round(newMarginPerHour * 100) / 100,
            newMarginPercent,
            newMarginPerSession: Math.round(newMarginPerSession * 100) / 100,
            newMarginSessionPercent,
            newBreakEvenHours,
            hoursSavedBreakEven,
            maxChurnTolerancePct
        };
    }, [study]);

    const activeSim = useMemo(
        () => simulateScenario(targetRate, expectedChurnPct, includeDiscounted),
        [targetRate, expectedChurnPct, includeDiscounted, simulateScenario]
    );

    const scenarioRows = useMemo(() => {
        const configs = [
            { rate: 40, tag: 'Actual', tagColor: '#64748b', tagBg: '#f1f5f9', note: 'Margen crítico' },
            { rate: 42, tag: 'Mínima (+5%)', tagColor: '#b45309', tagBg: '#fef3c7', note: 'Ajuste IPC básico' },
            { rate: 43, tag: 'Moderada (+7,5%)', tagColor: '#1d4ed8', tagBg: '#dbeafe', note: 'Muy asumible' },
            { rate: 44, tag: 'Equilibrada (+10%)', tagColor: '#059669', tagBg: '#d1fae5', note: 'Recomendada' },
            { rate: 45, tag: 'Óptima (+12,5%)', tagColor: '#7c3aed', tagBg: '#ede9fe', note: 'Unifica con Individual 45€' }
        ];
        return configs.map(c => ({
            ...c,
            sim: simulateScenario(c.rate, expectedChurnPct, includeDiscounted)
        }));
    }, [expectedChurnPct, includeDiscounted, simulateScenario]);

    // Semáforo de salud del margen actual a 40€
    const healthStatus = useMemo(() => {
        if (study.marginPercentAt40 < 10) {
            return {
                label: 'Margen Crítico',
                color: '#dc2626',
                bg: '#fef2f2',
                border: '#fecaca'
            };
        }
        if (study.marginPercentAt40 < 18) {
            return {
                label: 'Margen Ajustado',
                color: '#d97706',
                bg: '#fffbeb',
                border: '#fde68a'
            };
        }
        return {
            label: 'Margen Saludable',
            color: '#059669',
            bg: '#ecfdf5',
            border: '#a7f3d0'
        };
    }, [study.marginPercentAt40]);

    // Estado vacío si todavía no hay extractos bancarios subidos en este curso
    if (study.monthsAnalyzed === 0) {
        return (
            <div className="card" style={{ padding: '2rem', textAlign: 'center', border: '1px dashed #cbd5e1', background: '#f8fafc' }}>
                <div style={{ width: 48, height: 48, borderRadius: 14, background: '#eff6ff', color: '#3b82f6', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
                    <Calculator size={24} />
                </div>
                <h4 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#1e293b', margin: '0 0 6px' }}>
                    Estudio de Coste por Hora de Terapia
                </h4>
                <p style={{ fontSize: '0.82rem', color: '#64748b', maxWidth: 520, margin: '0 auto' }}>
                    Sube al menos un extracto bancario en <strong>Vista Mensual</strong> para calcular automáticamente el coste real de cada hora de terapia frente a la tarifa habitual de 40 € y simular la subida de Enero.
                </p>
            </div>
        );
    }

    const monthlyChartData = study.monthlySeries.map(m => ({
        name: m.shortLabel,
        'Coste / Hora (60m)': m.costPerHour,
        'Coste / Sesión': m.costPerSession,
        'Tarifa Habitual': study.standardRate,
        bankExpenses: m.bankExpenses,
        billableHours: m.billableHours,
        taxExpense: m.taxExpense
    }));

    const affectedMonthlySessions = Math.round(
        study.avgMonthlyStandard40Sessions + (includeDiscounted ? study.avgMonthlyDiscountedSessions : 0)
    );

    interface CostTooltipProps {
        active?: boolean;
        payload?: { payload: typeof monthlyChartData[number] }[];
        label?: string;
    }

    const CostChartTooltip = ({ active, payload, label }: CostTooltipProps) => {
        if (!active || !payload || !payload.length) return null;
        const row = payload[0]?.payload;
        return (
            <div style={{
                background: 'rgba(255,255,255,0.98)',
                padding: '12px 14px',
                borderRadius: 12,
                border: '1px solid #e2e8f0',
                boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                fontSize: 12
            }}>
                <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: 6, borderBottom: '1px solid #f1f5f9', paddingBottom: 4 }}>
                    {label}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 3 }}>
                    <span style={{ color: '#ef4444', fontWeight: 600 }}>Coste / Hora (60m):</span>
                    <strong style={{ color: '#0f172a' }}>{formatCurrency(row['Coste / Hora (60m)'])}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 3 }}>
                    <span style={{ color: '#6366f1', fontWeight: 600 }}>Coste / Sesión:</span>
                    <strong style={{ color: '#0f172a' }}>{formatCurrency(row['Coste / Sesión'])}</strong>
                </div>
                <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed #e2e8f0', fontSize: 11, color: '#64748b' }}>
                    <div>Gastos banco: <strong>{formatCurrency(row.bankExpenses, 0)}</strong></div>
                    <div>Horas facturables: <strong>{formatNumber(row.billableHours)} h</strong></div>
                    {row.taxExpense > 0 && (
                        <div style={{ color: '#e11d48', marginTop: 2 }}>
                            Incluye AEAT trimestral: <strong>{formatCurrency(row.taxExpense, 0)}</strong>
                        </div>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* ===== CABECERA DEL ESTUDIO ===== */}
            <div style={{
                background: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)',
                border: '1px solid #e2e8f0',
                borderRadius: 20,
                padding: '1.5rem 1.75rem',
                boxShadow: '0 4px 20px rgba(0,0,0,0.03)'
            }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{
                            padding: 10,
                            borderRadius: 14,
                            background: 'linear-gradient(135deg, #4f46e5 0%, #2563eb 100%)',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 4px 12px rgba(79, 70, 229, 0.28)'
                        }}>
                            <Calculator size={22} />
                        </div>
                        <div>
                            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                                Estudio de Coste por Hora de Terapia & Revisión Tarifa Enero {startYear + 1}
                            </h3>
                            <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '3px 0 0' }}>
                                Cálculo real basado en <strong>{study.monthsAnalyzed} {study.monthsAnalyzed === 1 ? 'mes' : 'meses'}</strong> con extracto bancario ({study.analyzedMonthLabels.join(', ')}) frente a la tarifa habitual de <strong>40 €/hora</strong>
                            </p>
                        </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            padding: '4px 10px',
                            borderRadius: 20,
                            background: healthStatus.bg,
                            color: healthStatus.color,
                            border: `1px solid ${healthStatus.border}`
                        }}>
                            {study.marginPercentAt40 < 10 ? <ShieldAlert size={13} /> : <CheckCircle2 size={13} />}
                            {healthStatus.label} a 40€
                        </span>
                        {study.hasQuarterlyTaxesInSample ? (
                            <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                padding: '4px 10px',
                                borderRadius: 20,
                                background: '#eff6ff',
                                color: '#1d4ed8',
                                border: '1px solid #bfdbfe'
                            }}>
                                <CheckCircle2 size={13} /> Incluye IRPF trimestral ({formatCurrency(study.totalTaxesInSample, 0)})
                            </span>
                        ) : (
                            <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                padding: '4px 10px',
                                borderRadius: 20,
                                background: '#fffbeb',
                                color: '#b45309',
                                border: '1px solid #fde68a'
                            }}>
                                <AlertTriangle size={13} /> Sin liquidación trimestral AEAT en muestra
                            </span>
                        )}
                    </div>
                </div>

                {/* ===== 4 KPIs PRINCIPALES DEL ESTUDIO ===== */}
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '1rem'
                }}>
                    {/* KPI 1: Coste Real por Hora */}
                    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: '1rem 1.15rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                Coste Real / Hora (60m)
                            </span>
                            <Euro size={15} color="#ef4444" />
                        </div>
                        <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#0f172a', lineHeight: 1.1 }}>
                            {formatCurrency(study.costPerHour)}
                        </div>
                        <div style={{ marginTop: 6, fontSize: '0.72rem', color: '#64748b', lineHeight: 1.4 }}>
                            Por sesión media: <strong style={{ color: '#334155' }}>{formatCurrency(study.costPerSession)}</strong>
                            <br />
                            {formatCurrency(study.avgMonthlyExpenses, 0)}/mes ÷ {formatNumber(study.avgMonthlyBillableHours)} h/mes
                        </div>
                    </div>

                    {/* KPI 2: Margen sobre Hora Habitual 40€ */}
                    <div style={{ background: healthStatus.bg, border: `1px solid ${healthStatus.border}`, borderRadius: 14, padding: '1rem 1.15rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: healthStatus.color, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                Margen en Tarifa 40 €
                            </span>
                            <Scale size={15} color={healthStatus.color} />
                        </div>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, lineHeight: 1.1 }}>
                            <span style={{ fontSize: '1.65rem', fontWeight: 900, color: healthStatus.color }}>
                                {study.marginPerHourAt40 >= 0 ? '+' : ''}{formatCurrency(study.marginPerHourAt40)}
                            </span>
                            <span style={{ fontSize: '0.82rem', fontWeight: 800, color: healthStatus.color }}>
                                ({study.marginPercentAt40}%)
                            </span>
                        </div>
                        <div style={{ marginTop: 6, fontSize: '0.72rem', color: '#475569', lineHeight: 1.4 }}>
                            Por sesión (45–60m): <strong>{study.marginPerSessionAt40 >= 0 ? '+' : ''}{formatCurrency(study.marginPerSessionAt40)} ({study.marginPercentSessionAt40}%)</strong>
                            <br />
                            Objetivo sano clínica: <strong>15% – 22%</strong>
                        </div>
                    </div>

                    {/* KPI 3: Punto de Equilibrio */}
                    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: '1rem 1.15rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                Punto Equilibrio (a 40 €)
                            </span>
                            <Clock size={15} color="#f59e0b" />
                        </div>
                        <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#0f172a', lineHeight: 1.1 }}>
                            {formatNumber(study.breakEvenHoursAt40, 0)} <span style={{ fontSize: '0.9rem', fontWeight: 700, color: '#64748b' }}>h/mes</span>
                        </div>
                        <div style={{ marginTop: 6, fontSize: '0.72rem', color: '#64748b', lineHeight: 1.4 }}>
                            Actividad media real: <strong style={{ color: '#0f172a' }}>{formatNumber(study.avgMonthlyBillableHours, 0)} h/mes</strong>
                            <br />
                            Colchón seguridad: <strong style={{ color: study.safetyMarginPercent < 10 ? '#dc2626' : '#059669' }}>{study.safetyMarginPercent > 0 ? '+' : ''}{study.safetyMarginPercent}%</strong>
                        </div>
                    </div>

                    {/* KPI 4: Peso de la tarifa 40€ e Ingreso Medio */}
                    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: '1rem 1.15rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                Peso Tarifa Habitual
                            </span>
                            <Layers size={15} color="#3b82f6" />
                        </div>
                        <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#0f172a', lineHeight: 1.1 }}>
                            {Math.round(study.avgMonthlyStandard40Sessions)} <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#64748b' }}>ses./mes</span>
                        </div>
                        <div style={{ marginTop: 6, fontSize: '0.72rem', color: '#64748b', lineHeight: 1.4 }}>
                            +{Math.round(study.avgMonthlyDiscountedSessions)} con dto. (<strong>{study.standard40SharePercent}%</strong> del total)
                            <br />
                            Ingreso medio global: <strong style={{ color: '#059669' }}>{formatCurrency(study.avgRevenuePerHour)}/h</strong>
                        </div>
                    </div>
                </div>

                {/* Alerta informativa si se detectaron aportaciones de socios en ingresos */}
                {study.capitalInjectionsDetected > 0 && (
                    <div style={{
                        marginTop: '1rem',
                        padding: '0.75rem 1rem',
                        borderRadius: 12,
                        background: '#fff7ed',
                        border: '1px solid #fed7aa',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        fontSize: '0.76rem',
                        color: '#9a3412',
                        lineHeight: 1.45
                    }}>
                        <Info size={16} style={{ flexShrink: 0, marginTop: 2, color: '#ea580c' }} />
                        <div>
                            <strong>Nota de auditoría bancaria:</strong> Se han detectado <strong>{formatCurrency(study.capitalInjectionsDetected, 0)}</strong> en concepto de <em>Aportación</em> en los ingresos bancarios del periodo. El coste/hora de este estudio se calcula únicamente sobre los <strong>gastos reales de explotación</strong> ({formatCurrency(study.totalExpensesAnalyzed, 0)}), por lo que el dato es limpio y no está distorsionado por inyecciones de tesorería.
                        </div>
                    </div>
                )}
            </div>

            {/* ===== RADIOGRAFÍA DE LOS 40 € + EVOLUCIÓN MENSUAL DEL COSTE/HORA ===== */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem' }}>
                {/* Panel Izquierdo: ¿A dónde va cada euro de una hora de 40€? */}
                <div className="card" style={{ padding: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#1e293b', margin: '0 0 4px' }}>
                        ¿A dónde van los 40 € de cada hora de terapia?
                    </h4>
                    <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0 0 1.15rem' }}>
                        Distribución real del coste por hora según los extractos bancarios ({study.analyzedMonthLabels.join(' – ')})
                    </p>

                    {/* Barra apilada visual de los 40€ */}
                    <div style={{ marginBottom: '1.25rem' }}>
                        <div style={{
                            display: 'flex',
                            height: 28,
                            borderRadius: 10,
                            overflow: 'hidden',
                            background: '#f1f5f9',
                            border: '1px solid #e2e8f0'
                        }}>
                            {study.breakdown.map(b => {
                                const widthPct = Math.min(100, (b.costPerHour / Math.max(study.standardRate, study.costPerHour)) * 100);
                                return (
                                    <div
                                        key={b.id}
                                        title={`${b.label}: ${formatCurrency(b.costPerHour)}/h (${b.percentageOfCost}% del gasto)`}
                                        style={{
                                            width: `${widthPct}%`,
                                            background: b.color,
                                            transition: 'width 0.5s ease'
                                        }}
                                    />
                                );
                            })}
                            {study.marginPerHourAt40 > 0 && (
                                <div
                                    title={`Margen neto libre: +${formatCurrency(study.marginPerHourAt40)}/h`}
                                    style={{
                                        width: `${(study.marginPerHourAt40 / study.standardRate) * 100}%`,
                                        background: '#10b981'
                                    }}
                                />
                            )}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: '0.72rem', fontWeight: 700 }}>
                            <span style={{ color: '#dc2626' }}>Coste consumido: {formatCurrency(study.costPerHour)} ({Math.round((study.costPerHour / study.standardRate) * 100)}%)</span>
                            <span style={{ color: study.marginPerHourAt40 >= 0 ? '#059669' : '#dc2626' }}>
                                Margen libre: {study.marginPerHourAt40 >= 0 ? '+' : ''}{formatCurrency(study.marginPerHourAt40)}
                            </span>
                        </div>
                    </div>

                    {/* Desglose por bloque */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {study.breakdown.map(b => (
                            <div
                                key={b.id}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 10,
                                    padding: '8px 11px',
                                    background: '#f8fafc',
                                    borderRadius: 10,
                                    border: '1px solid #f1f5f9'
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, minWidth: 0 }}>
                                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: b.color, marginTop: 4, flexShrink: 0 }} />
                                    <div>
                                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1e293b' }}>{b.label}</div>
                                        <div style={{ fontSize: '0.68rem', color: '#64748b' }}>
                                            Media {formatCurrency(b.monthlyAverage, 0)}/mes · {b.percentageOfCost}% del gasto
                                        </div>
                                    </div>
                                </div>
                                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                    <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0f172a' }}>
                                        {formatCurrency(b.costPerHour)}<span style={{ fontSize: '0.68rem', color: '#64748b', fontWeight: 600 }}>/h</span>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Panel Derecho: Evolución mensual Coste/Hora vs Tarifa 40€ */}
                <div className="card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                    <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: '1rem' }}>
                            <div>
                                <h4 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#1e293b', margin: '0 0 4px' }}>
                                    Evolución Mensual: Coste Real vs Tarifa 40 €
                                </h4>
                                <p style={{ fontSize: '0.75rem', color: '#64748b', margin: 0 }}>
                                    Se actualiza automáticamente al subir nuevos extractos bancarios
                                </p>
                            </div>
                        </div>

                        <div style={{ height: 220, width: '100%' }}>
                            <ResponsiveContainer minWidth={0}>
                                <ComposedChart data={monthlyChartData} margin={{ top: 12, right: 12, left: -12, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b', fontWeight: 700 }} />
                                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} domain={[0, (dataMax: number) => Math.max(50, Math.ceil(dataMax + 5))]} />
                                    <Tooltip content={<CostChartTooltip />} />
                                    <ReferenceLine y={study.standardRate} stroke="#10b981" strokeWidth={2} strokeDasharray="5 5" label={{ value: 'Tarifa 40€', position: 'insideTopRight', fill: '#059669', fontSize: 11, fontWeight: 700 }} />
                                    <Bar dataKey="Coste / Hora (60m)" fill="#ef4444" radius={[6, 6, 0, 0]} barSize={26} />
                                    <Line type="monotone" dataKey="Coste / Sesión" stroke="#6366f1" strokeWidth={2.5} dot={{ r: 4, fill: '#6366f1' }} />
                                </ComposedChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* Mini tabla resumen de los meses analizados */}
                    <div style={{ marginTop: '1rem', border: '1px solid #f1f5f9', borderRadius: 10, overflow: 'hidden' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem' }}>
                            <thead style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                                <tr>
                                    <th style={{ padding: '7px 10px', textAlign: 'left', color: '#64748b' }}>Mes</th>
                                    <th style={{ padding: '7px 10px', textAlign: 'right', color: '#64748b' }}>Gastos</th>
                                    <th style={{ padding: '7px 10px', textAlign: 'right', color: '#64748b' }}>Horas</th>
                                    <th style={{ padding: '7px 10px', textAlign: 'right', color: '#64748b' }}>Coste/h</th>
                                    <th style={{ padding: '7px 10px', textAlign: 'right', color: '#64748b' }}>Margen 40€</th>
                                </tr>
                            </thead>
                            <tbody>
                                {study.monthlySeries.map(m => (
                                    <tr key={m.monthKey} style={{ borderBottom: '1px solid #f8fafc' }}>
                                        <td style={{ padding: '7px 10px', fontWeight: 700, color: '#1e293b' }}>
                                            {m.shortLabel}
                                            {m.taxExpense > 500 && (
                                                <span style={{ marginLeft: 5, fontSize: '0.62rem', background: '#ffe4e6', color: '#be123c', padding: '1px 5px', borderRadius: 6, fontWeight: 700 }}>
                                                    AEAT
                                                </span>
                                            )}
                                        </td>
                                        <td style={{ padding: '7px 10px', textAlign: 'right', color: '#475569' }}>{formatCurrency(m.bankExpenses, 0)}</td>
                                        <td style={{ padding: '7px 10px', textAlign: 'right', color: '#475569' }}>{formatNumber(m.billableHours)}h</td>
                                        <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: m.costPerHour > 40 ? '#dc2626' : '#0f172a' }}>
                                            {formatCurrency(m.costPerHour)}
                                        </td>
                                        <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: m.marginAt40 >= 0 ? '#059669' : '#dc2626' }}>
                                            {m.marginAt40 >= 0 ? '+' : ''}{formatCurrency(m.marginAt40)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* ===== SIMULADOR INTERACTIVO DE SUBIDA DE TARIFA PARA ENERO ===== */}
            <div className="card" style={{ padding: '1.75rem', border: '1px solid #c7d2fe', background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div style={{ padding: 9, borderRadius: 12, background: '#eef2ff', color: '#4f46e5' }}>
                            <Sliders size={20} />
                        </div>
                        <div>
                            <h4 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                                Simulador de Subida de Tarifa · Enero {startYear + 1}
                            </h4>
                            <p style={{ fontSize: '0.76rem', color: '#64748b', margin: '2px 0 0' }}>
                                Calcula el impacto real sobre las ~{affectedMonthlySessions} sesiones/mes ligadas a la tarifa habitual de 40 €
                            </p>
                        </div>
                    </div>

                    {/* Botones rápidos de tarifa */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {PRESET_RATES.map(r => (
                            <button
                                key={r}
                                onClick={() => setTargetRate(r)}
                                style={{
                                    padding: '6px 12px',
                                    borderRadius: 10,
                                    border: targetRate === r ? '1.5px solid #4f46e5' : '1px solid #e2e8f0',
                                    background: targetRate === r ? '#4f46e5' : '#fff',
                                    color: targetRate === r ? '#fff' : '#334155',
                                    fontWeight: 800,
                                    fontSize: '0.78rem',
                                    cursor: 'pointer',
                                    transition: 'all 0.15s'
                                }}
                            >
                                {r} € <span style={{ opacity: 0.85, fontSize: '0.68rem' }}>(+{r - 40}€)</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Controles del simulador */}
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                    gap: '1rem',
                    padding: '1rem 1.25rem',
                    background: '#fff',
                    borderRadius: 14,
                    border: '1px solid #e2e8f0',
                    marginBottom: '1.25rem'
                }}>
                    {/* Control 1: Slider tarifa */}
                    <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#334155' }}>
                                Nueva Tarifa Habitual (Enero)
                            </label>
                            <span style={{ fontSize: '0.95rem', fontWeight: 900, color: '#4f46e5' }}>
                                {formatCurrency(targetRate)} <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 700 }}>(+{activeSim.pctIncrease}%)</span>
                            </span>
                        </div>
                        <input
                            type="range"
                            min={40}
                            max={50}
                            step={0.5}
                            value={targetRate}
                            onChange={(e) => setTargetRate(parseFloat(e.target.value))}
                            style={{ width: '100%', accentColor: '#4f46e5', cursor: 'pointer' }}
                        />
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', color: '#94a3b8', marginTop: 2 }}>
                            <span>40 € (Actual)</span>
                            <span>45 €</span>
                            <span>50 €</span>
                        </div>
                    </div>

                    {/* Control 2: Sensibilidad / Posibles bajas */}
                    <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#334155' }}>
                                Hipótesis de bajas por subida
                            </label>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: expectedChurnPct > 0 ? '#d97706' : '#059669' }}>
                                {expectedChurnPct === 0 ? 'Sin bajas (0%)' : `-${expectedChurnPct}% sesiones`}
                            </span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {CHURN_PRESETS.map(p => (
                                <button
                                    key={p.value}
                                    onClick={() => setExpectedChurnPct(p.value)}
                                    style={{
                                        padding: '5px 9px',
                                        borderRadius: 8,
                                        border: expectedChurnPct === p.value ? '1px solid #d97706' : '1px solid #e2e8f0',
                                        background: expectedChurnPct === p.value ? '#fffbeb' : '#f8fafc',
                                        color: expectedChurnPct === p.value ? '#b45309' : '#64748b',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    {p.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Control 3: Alcance sobre tarifas con descuento */}
                    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: '0.76rem', color: '#334155' }}>
                            <input
                                type="checkbox"
                                checked={includeDiscounted}
                                onChange={(e) => setIncludeDiscounted(e.target.checked)}
                                style={{ marginTop: 3, accentColor: '#4f46e5', width: 15, height: 15 }}
                            />
                            <span>
                                <strong>Aplicar también a tarifas con % descuento</strong>
                                <span style={{ display: 'block', fontSize: '0.69rem', color: '#64748b', marginTop: 2 }}>
                                    Incluye las ~{Math.round(study.avgMonthlyDiscountedSessions)} sesiones/mes con descuento sobre 40€ (ej. 10% dto. pasaría de 36€ a {formatCurrency(targetRate * 0.9)})
                                </span>
                            </span>
                        </label>
                    </div>
                </div>

                {/* 4 Tarjetas de Resultado de la Simulación */}
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: '1rem',
                    marginBottom: '1.5rem'
                }}>
                    <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 14, padding: '1rem 1.15rem' }}>
                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#047857', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                            Impacto Mensual (Mes Lectivo)
                        </div>
                        <div style={{ fontSize: '1.55rem', fontWeight: 900, color: activeSim.monthlyNetExtra >= 0 ? '#059669' : '#dc2626', display: 'flex', alignItems: 'center', gap: 4 }}>
                            <ArrowUpRight size={20} />
                            {activeSim.monthlyNetExtra >= 0 ? '+' : ''}{formatCurrency(activeSim.monthlyNetExtra, 0)}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#065f46', marginTop: 4 }}>
                            {expectedChurnPct > 0
                                ? `Bruto sin bajas: +${formatCurrency(activeSim.monthlyGrossExtra, 0)}/mes`
                                : `Sobre ~${affectedMonthlySessions} sesiones/mes`}
                        </div>
                    </div>

                    <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 14, padding: '1rem 1.15rem' }}>
                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                            Resto de Curso (Ene – Sep)
                        </div>
                        <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#1e40af' }}>
                            {activeSim.janToSepImpact >= 0 ? '+' : ''}{formatCurrency(activeSim.janToSepImpact, 0)}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#1e3a8a', marginTop: 4 }}>
                            9 meses ({JAN_TO_SEP_EQ_MONTHS} eq. ajustando verano al 50%)
                        </div>
                    </div>

                    <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: 14, padding: '1rem 1.15rem' }}>
                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                            Impacto Anual (12 Meses)
                        </div>
                        <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#5b21b6' }}>
                            {activeSim.annualImpact >= 0 ? '+' : ''}{formatCurrency(activeSim.annualImpact, 0)}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#4c1d95', marginTop: 4 }}>
                            ~{ANNUAL_EQ_MONTHS} meses eq. (incl. festivos y verano)
                        </div>
                    </div>

                    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: '1rem 1.15rem' }}>
                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                            Nuevo Margen & Break-Even
                        </div>
                        <div style={{ fontSize: '1.35rem', fontWeight: 900, color: activeSim.newMarginPercent >= 15 ? '#059669' : '#0f172a' }}>
                            {activeSim.newMarginPercent}% <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b' }}>(+{formatCurrency(activeSim.newMarginPerHour)}/h)</span>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#475569', marginTop: 4 }}>
                            Equilibrio baja a <strong>{formatNumber(activeSim.newBreakEvenHours, 0)} h/mes</strong> (-{formatNumber(activeSim.hoursSavedBreakEven, 0)}h)
                            <br />
                            Tolera hasta <strong>{activeSim.maxChurnTolerancePct}% bajas</strong> sin perder ingresos
                        </div>
                    </div>
                </div>

                {/* Tabla Comparativa de Escenarios */}
                <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 14, background: '#fff' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', textAlign: 'left' }}>
                        <thead style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                            <tr>
                                <th style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700 }}>Escenario Tarifa</th>
                                <th style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700, textAlign: 'right' }}>Margen / Hora</th>
                                <th style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700, textAlign: 'right' }}>Margen / Sesión</th>
                                <th style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700, textAlign: 'center' }}>Break-Even</th>
                                <th style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700, textAlign: 'right' }}>Extra / Mes</th>
                                <th style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700, textAlign: 'right' }}>Ene – Sep</th>
                                <th style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700, textAlign: 'right' }}>Anual (12m)</th>
                                <th style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700, textAlign: 'center' }}>Tolerancia Bajas</th>
                            </tr>
                        </thead>
                        <tbody>
                            {scenarioRows.map(({ rate, tag, tagColor, tagBg, note, sim }) => {
                                const isSelected = Math.abs(targetRate - rate) < 0.01;
                                return (
                                    <tr
                                        key={rate}
                                        onClick={() => setTargetRate(rate)}
                                        style={{
                                            borderBottom: '1px solid #f1f5f9',
                                            background: isSelected ? '#eef2ff' : '#fff',
                                            cursor: 'pointer',
                                            transition: 'background 0.15s'
                                        }}
                                    >
                                        <td style={{ padding: '10px 12px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                                <strong style={{ fontSize: '0.88rem', color: '#0f172a' }}>{rate} €</strong>
                                                <span style={{
                                                    fontSize: '0.66rem',
                                                    fontWeight: 800,
                                                    padding: '2px 7px',
                                                    borderRadius: 10,
                                                    background: tagBg,
                                                    color: tagColor
                                                }}>
                                                    {tag}
                                                </span>
                                            </div>
                                            <div style={{ fontSize: '0.68rem', color: '#64748b', marginTop: 2 }}>{note}</div>
                                        </td>
                                        <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800, color: sim.newMarginPercent >= 13 ? '#059669' : (sim.newMarginPercent >= 8 ? '#d97706' : '#dc2626') }}>
                                            +{formatCurrency(sim.newMarginPerHour)} ({sim.newMarginPercent}%)
                                        </td>
                                        <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>
                                            +{formatCurrency(sim.newMarginPerSession)} ({sim.newMarginSessionPercent}%)
                                        </td>
                                        <td style={{ padding: '10px 12px', textAlign: 'center', color: '#475569', fontWeight: 600 }}>
                                            {formatNumber(sim.newBreakEvenHours, 0)} h/mes
                                        </td>
                                        <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800, color: sim.monthlyNetExtra > 0 ? '#059669' : '#94a3b8' }}>
                                            {rate === 40 ? 'Base' : `${sim.monthlyNetExtra >= 0 ? '+' : ''}${formatCurrency(sim.monthlyNetExtra, 0)}`}
                                        </td>
                                        <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800, color: sim.janToSepImpact > 0 ? '#1d4ed8' : '#94a3b8' }}>
                                            {rate === 40 ? '—' : `${sim.janToSepImpact >= 0 ? '+' : ''}${formatCurrency(sim.janToSepImpact, 0)}`}
                                        </td>
                                        <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 900, color: sim.annualImpact > 0 ? '#5b21b6' : '#94a3b8' }}>
                                            {rate === 40 ? '—' : `${sim.annualImpact >= 0 ? '+' : ''}${formatCurrency(sim.annualImpact, 0)}`}
                                        </td>
                                        <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700, color: '#475569' }}>
                                            {rate === 40 ? '—' : `Hasta ${sim.maxChurnTolerancePct}%`}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* ===== CONCLUSIÓN Y RECOMENDACIÓN EJECUTIVA PARA DIRECCIÓN ===== */}
            <div style={{
                background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
                borderRadius: 18,
                padding: '1.5rem 1.75rem',
                color: '#fff',
                boxShadow: '0 10px 25px rgba(15, 23, 42, 0.2)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: '1rem' }}>
                    <div style={{ padding: 8, borderRadius: 10, background: 'rgba(99, 102, 241, 0.2)', color: '#a5b4fc' }}>
                        <Sparkles size={18} />
                    </div>
                    <div>
                        <h4 style={{ fontSize: '1rem', fontWeight: 800, margin: 0, color: '#fff' }}>
                            Conclusión y Recomendación de Tarifa para Enero {startYear + 1}
                        </h4>
                        <p style={{ fontSize: '0.74rem', color: '#94a3b8', margin: '2px 0 0' }}>
                            Hoja de ruta recomendada según la estructura real de costes de Centro Proyecta
                        </p>
                    </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.9rem' }}>
                    <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 12, padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#fca5a5', fontSize: '0.78rem', fontWeight: 800, marginBottom: 4 }}>
                            <AlertTriangle size={14} /> 1. Diagnóstico a 40 €
                        </div>
                        <p style={{ fontSize: '0.74rem', color: '#cbd5e1', margin: 0, lineHeight: 1.5 }}>
                            Con un coste real de <strong>{formatCurrency(study.costPerHour)}/hora</strong> (personal + SS + IRPF superan el 80% del gasto), la hora habitual de 40 € opera casi en punto muerto ({study.marginPercentAt40}% margen). Cualquier mes con festivos o el descenso de julio–agosto (~50% menos citas) genera tensión de caja.
                        </p>
                    </div>

                    <div style={{ background: 'rgba(16, 185, 129, 0.1)', borderRadius: 12, padding: '12px 14px', border: '1px solid rgba(52, 211, 153, 0.25)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#6ee7b7', fontSize: '0.78rem', fontWeight: 800, marginBottom: 4 }}>
                            <TrendingUp size={14} /> 2. Rango Recomendado: 43 € – 45 €
                        </div>
                        <p style={{ fontSize: '0.74rem', color: '#d1fae5', margin: 0, lineHeight: 1.5 }}>
                            <strong>44 € (+4 €, +10%)</strong> ofrece el mejor equilibrio entre aceptación familiar (+16 €/mes en terapia semanal) y salud financiera (+{formatCurrency(simulateScenario(44, 0, true).annualImpact, 0)}/año). <strong>45 € (+5 €)</strong> unifica tarifas con la <em>Sesión Individual (45€)</em> y asegura colchón completo de verano (+{formatCurrency(simulateScenario(45, 0, true).annualImpact, 0)}/año).
                        </p>
                    </div>

                    <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 12, padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#93c5fd', fontSize: '0.78rem', fontWeight: 800, marginBottom: 4 }}>
                            <CheckCircle2 size={14} /> 3. Estrategia de Implantación
                        </div>
                        <p style={{ fontSize: '0.74rem', color: '#cbd5e1', margin: 0, lineHeight: 1.5 }}>
                            Comunicar en diciembre con antelación (actualización anual de costes y calidad clínica), aplicar la nueva tarifa a nuevas altas desde ya y mantener descuentos vigentes en ficha para hermanos o alta frecuencia (&ge;2 sesiones/semana) para minimizar cualquier baja.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default TherapyCostStudy;
