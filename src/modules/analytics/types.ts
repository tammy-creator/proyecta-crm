export type FinancialCategoryGroup = 'INCOME' | 'EXPENSE';

export type FinancialCategory =
    // Ingresos
    | 'INGRESOS_PACIENTES'
    | 'LIQUIDACION_TPV'
    | 'BECAS_SUBVENCIONES'
    | 'OTROS_INGRESOS'
    // Gastos
    | 'NOMINAS_EQUIPO'
    | 'SEGURIDAD_SOCIAL'
    | 'ALQUILER_LOCAL'
    | 'SUMINISTROS'
    | 'COMUNICACIONES'
    | 'SEGUROS'
    | 'FINANCIERO_PRESTAMOS'
    | 'COMISIONES_BANCARIAS'
    | 'SOFTWARE_SERVICIOS'
    | 'SERVICIOS_PROFESIONALES'
    | 'FORMACION_UNIVERSIDAD'
    | 'MATERIAL_MANTENIMIENTO'
    | 'IMPUESTOS_TASAS'
    | 'OTROS_GASTOS';

export interface CategoryMeta {
    label: string;
    group: FinancialCategoryGroup;
    color: string;
    description: string;
}

export const FINANCIAL_CATEGORIES: Record<FinancialCategory, CategoryMeta> = {
    INGRESOS_PACIENTES: {
        label: 'Ingresos Pacientes',
        group: 'INCOME',
        color: '#10b981',
        description: 'Transferencias y cobros de sesiones de familias y pacientes'
    },
    LIQUIDACION_TPV: {
        label: 'Liquidación TPV / Datáfono',
        group: 'INCOME',
        color: '#06b6d4',
        description: 'Abonos periódicos de datáfono / tarjeta del banco'
    },
    BECAS_SUBVENCIONES: {
        label: 'Becas y Ayudas',
        group: 'INCOME',
        color: '#3b82f6',
        description: 'Becas MEC, ayudas públicas y subvenciones'
    },
    OTROS_INGRESOS: {
        label: 'Otros Ingresos',
        group: 'INCOME',
        color: '#84cc16',
        description: 'Intereses, devoluciones u otros abonos'
    },
    NOMINAS_EQUIPO: {
        label: 'Nóminas y Terapeutas',
        group: 'EXPENSE',
        color: '#6366f1',
        description: 'Transferencias a profesionales, nóminas y retribuciones'
    },
    SEGURIDAD_SOCIAL: {
        label: 'Seguridad Social (TGSS)',
        group: 'EXPENSE',
        color: '#3b82f6',
        description: 'Cotizaciones Seguridad Social régimen general y autónomos'
    },
    ALQUILER_LOCAL: {
        label: 'Alquiler y Centro',
        group: 'EXPENSE',
        color: '#f59e0b',
        description: 'Renta del local, comunidad de propietarios e instalaciones'
    },
    SUMINISTROS: {
        label: 'Suministros (Luz, Agua, Gas)',
        group: 'EXPENSE',
        color: '#eab308',
        description: 'Facturas de electricidad, agua y gas del centro'
    },
    COMUNICACIONES: {
        label: 'Teléfono e Internet',
        group: 'EXPENSE',
        color: '#14b8a6',
        description: 'Telefonía fija, móvil y fibra óptica'
    },
    SEGUROS: {
        label: 'Seguros y Mutuas',
        group: 'EXPENSE',
        color: '#10b981',
        description: 'Responsabilidad civil, seguros de salud y coberturas'
    },
    FINANCIERO_PRESTAMOS: {
        label: 'Préstamos y Amortizaciones',
        group: 'EXPENSE',
        color: '#ec4899',
        description: 'Amortización de deudas, créditos y préstamos'
    },
    COMISIONES_BANCARIAS: {
        label: 'Comisiones Bancarias y TPV',
        group: 'EXPENSE',
        color: '#64748b',
        description: 'Mantenimiento de cuenta, datáfono TPV y transferencias'
    },
    SOFTWARE_SERVICIOS: {
        label: 'Software y Suscripciones',
        group: 'EXPENSE',
        color: '#38bdf8',
        description: 'Google Workspace, telefonía VoIP, hosting y herramientas digitales'
    },
    SERVICIOS_PROFESIONALES: {
        label: 'Servicios Profesionales y Asesoría',
        group: 'EXPENSE',
        color: '#8b5cf6',
        description: 'Asesoría jurídica, LOPD, prevención de riesgos y supervisión clínica'
    },
    FORMACION_UNIVERSIDAD: {
        label: 'Formación y Convenios',
        group: 'EXPENSE',
        color: '#0ea5e9',
        description: 'Convenios universitarios (UNIR), prácticas y formación continuada'
    },
    MATERIAL_MANTENIMIENTO: {
        label: 'Material y Compras',
        group: 'EXPENSE',
        color: '#a855f7',
        description: 'Material terapéutico, papelería, compras clínica y suministros'
    },
    IMPUESTOS_TASAS: {
        label: 'Impuestos y Hacienda',
        group: 'EXPENSE',
        color: '#f43f5e',
        description: 'Hacienda (AEAT), retenciones IRPF (Modelo 111, 115) y tributos'
    },
    OTROS_GASTOS: {
        label: 'Otros Gastos',
        group: 'EXPENSE',
        color: '#94a3b8',
        description: 'Gastos diversos no categorizados'
    }
};

export interface BankStatementMovement {
    id: string;
    date: string; // YYYY-MM-DD
    valueDate?: string; // YYYY-MM-DD
    operationDate?: string; // YYYY-MM-DD
    operationType?: string;
    concept: string;
    reference?: string;
    amount: number; // Positivo = Ingreso, Negativo = Gasto
    balance?: number;
    currency?: string;
    category: FinancialCategory;
    matchedPatientId?: string;
    matchedPatientName?: string;
    isManualReclassified?: boolean;
}

export interface MonthlyStatementData {
    monthKey: string; // YYYY-MM
    fileName: string;
    uploadedAt: string; // ISO date
    accountIban?: string;
    period?: string;
    movements: BankStatementMovement[];
    totalIncome: number;
    totalExpenses: number;
    netResult: number;
    realMargin: number; // Porcentaje de margen sobre ingresos (netResult / totalIncome * 100)
    expensesByCategory: Record<FinancialCategory, number>;
    incomeByCategory: Record<FinancialCategory, number>;
}

export interface MonthlyCollectionSummary {
    totalBilled: number;          // Facturación total teórica
    totalCollected: number;       // Cobrado efectivamente (Pagado)
    totalPending: number;         // Pendiente de cobro (Pendiente)
    collectionRate: number;       // % Cobrado / Facturado
    paidSessionsCount: number;
    pendingSessionsCount: number;
    byMethod: {
        method: string;
        amount: number;
        count: number;
        percentage: number;
    }[];
    pendingPatients: {
        patientId?: string;
        patientName: string;
        amount: number;
        count: number;
        lastDate: string;
    }[];
}

export type AiInsightCategory = 'COBROS' | 'GASTOS' | 'PRODUCTIVIDAD' | 'CANCELACIONES' | 'ESTRATEGIA';
export type AiInsightSeverity = 'HIGH' | 'MEDIUM' | 'LOW' | 'TIP';

export interface AiInsight {
    id: string;
    category: AiInsightCategory;
    severity: AiInsightSeverity;
    title: string;
    description: string;
    actionableRecommendation: string;
    estimatedImpact?: string;
}

export interface AiHealthDiagnosis {
    score: number; // 0 - 100
    level: 'EXCELLENT' | 'HEALTHY' | 'WARNING' | 'CRITICAL';
    title: string;
    summary: string;
    strengths: string[];
    criticalAlerts: string[];
    insights: AiInsight[];
    generatedAt: string;
}

export interface AcademicYearMonth {
    monthKey: string;      // "2026-09"
    monthLabel: string;    // "Septiembre 2026"
    shortLabel: string;    // "Sep 26"
    hasBankStatement: boolean;
    bankIncome: number;
    bankExpenses: number;
    bankNet: number;
    crmCollected: number;
    crmPending: number;
    crmBilled: number;
    sessionsCount: number;
    marginPercent: number;
    // Métricas clínicas reales para cálculo de coste por hora de terapia
    billableSessions: number;         // Citas clínicas facturables (>0€)
    billableHours: number;            // Horas reales de terapia facturables (60 min)
    standard40Sessions: number;       // Sesiones a tarifa habitual de 40€
    discountedStandardSessions: number; // Sesiones con descuento sobre tarifa 40€ (32€-39.99€)
    costPerHour: number;              // Gastos Banco / Horas facturables (si hay extracto)
    costPerSession: number;           // Gastos Banco / Sesiones facturables (si hay extracto)
    avgRevenuePerHour: number;        // Facturado CRM / Horas facturables
    taxExpense: number;               // Impuestos AEAT (Mod. 111/115) pagados ese mes
    payrollAndSsExpense: number;      // Nóminas + Seguridad Social del mes
}

export interface CostBlockBreakdown {
    id: string;
    label: string;
    totalAmount: number;
    monthlyAverage: number;
    costPerHour: number;
    percentageOfCost: number;
    percentageOf40: number;
    color: string;
    description: string;
}

export interface TherapyCostStudyData {
    standardRate: number;                 // Tarifa habitual de referencia (40€)
    monthsAnalyzed: number;               // Nº de meses con extracto bancario y actividad clínica
    analyzedMonthLabels: string[];        // Ej: ["Sep 26", "Oct 26", "Nov 26"]
    totalExpensesAnalyzed: number;        // Suma real de gastos bancarios de los meses analizados
    avgMonthlyExpenses: number;           // Gasto medio mensual real
    totalBillableHours: number;           // Suma de horas clínicas facturables en esos meses
    avgMonthlyBillableHours: number;      // Media de horas clínicas facturables/mes
    totalBillableSessions: number;        // Suma de sesiones clínicas facturables en esos meses
    avgMonthlyBillableSessions: number;   // Media de sesiones facturables/mes
    avgMonthlyStandard40Sessions: number; // Media mensual de sesiones exactas a 40€
    avgMonthlyDiscountedSessions: number; // Media mensual de sesiones con descuento sobre 40€ (32€-39.99€)
    standard40SharePercent: number;       // % que representan las sesiones de 40€ (+ descuentos) sobre el total
    costPerHour: number;                  // Coste real por hora de terapia (60 min)
    costPerSession: number;               // Coste real por sesión clínica media
    avgRevenuePerHour: number;            // Ingreso medio real CRM por hora (incluye valoraciones 70€, pautas 60€, etc.)
    marginPerHourAt40: number;            // 40€ - costPerHour
    marginPercentAt40: number;            // (40€ - costPerHour) / 40€ * 100
    marginPerSessionAt40: number;         // 40€ - costPerSession
    marginPercentSessionAt40: number;     // (40€ - costPerSession) / 40€ * 100
    breakEvenHoursAt40: number;           // Horas/mes necesarias a 40€ solo para cubrir costes
    safetyMarginPercent: number;          // Margen de seguridad sobre horas actuales vs break-even
    hasQuarterlyTaxesInSample: boolean;   // Si los meses analizados ya incluyen liquidación trimestral de IRPF/AEAT
    totalTaxesInSample: number;           // Total impuestos AEAT detectados en los meses analizados
    capitalInjectionsDetected: number;    // Aportaciones de socios detectadas en ingresos bancarios (no operativos)
    breakdown: CostBlockBreakdown[];      // Desglose por bloques de coste por hora
    monthlySeries: {
        monthKey: string;
        shortLabel: string;
        monthLabel: string;
        bankExpenses: number;
        billableHours: number;
        billableSessions: number;
        standard40Sessions: number;
        costPerHour: number;
        costPerSession: number;
        marginAt40: number;
        taxExpense: number;
        payrollAndSsExpense: number;
    }[];
}

export interface AcademicYearData {
    academicYearKey: string;   // "2026-2027"
    academicYearLabel: string; // "Curso 2026 - 2027 (Septiembre - Septiembre)"
    startYear: number;
    months: AcademicYearMonth[];
    accumulated: {
        totalBankIncome: number;
        totalBankExpenses: number;
        totalBankNet: number;
        totalCrmCollected: number;
        totalCrmPending: number;
        totalCrmBilled: number;
        totalSessions: number;
        overallMarginPercent: number;
        overallCollectionRate: number;
        averageMonthlyIncome: number;
        averageMonthlyExpenses: number;
        averageMonthlyNet: number;
        activeMonthsWithData: number;
    };
    therapyCostStudy: TherapyCostStudyData;
}

