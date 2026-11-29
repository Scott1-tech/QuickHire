/* Insights — every threshold the issues engine uses lives in this one object so
   ops can tune sensitivity in one place (and tests can override it). Times are
   minutes / hours / days as named; rates are 0–1 fractions. */
export const THRESHOLDS = {
  /** A rate change is only reported when its two-proportion z-score reaches this (1.96 ≈ 95% confidence) — keeps small samples from raising false alarms. */
  stats: { minZ: 1.96 },
  leads: {
    /** First outbound touch expected within this many minutes of lead creation. */
    firstContactSlaMin: 15,
    /** An uncontacted lead older than this many minutes makes the issue critical. */
    firstContactCriticalMin: 120,
    /** Recruiter speed-to-lead flagged when median ≥ this × team median … */
    slowSpeedFactor: 2,
    /** … and at least this many minutes slower than the team. */
    slowSpeedMinGapMin: 20,
    speedWindowDays: 30,
    minSpeedSample: 2,
    /** Source silence: no leads for max(minSilenceHours, silenceFactor × normal interval). */
    minSilenceHours: 24,
    silenceFactor: 3,
    sourceBaselineDays: 28,
    minSourceBaselineLeads: 8,
    /** Source quality: qualified % this period vs previous, both periods ≥ minLeads. */
    qualityPeriodDays: 14,
    qualityDropPts: 15,
    qualityMinLeads: 15,
  },
  calls: {
    missedReturnMin: 15,
    missedCriticalMin: 60,
    voicemailFollowUpHours: 1,
    connectPeriodDays: 7,
    connectDropPts: 8,
    connectMinCalls: 20,
    notesWindowDays: 7,
    smsPeriodDays: 7,
    smsReplyWindowHours: 24,
    smsDropPts: 10,
    smsMinSent: 15,
  },
  pipeline: {
    /** Past-SLA records over this multiple of the SLA make the issue critical. */
    slaCriticalFactor: 2,
    bunchingShare: 0.35,
    bunchingFactor: 2,
    bunchingMinCount: 4,
    conversionPeriodDays: 14,
    conversionDropPts: 12,
    conversionMinCohort: 10,
    backwardWindowDays: 14,
  },
  docs: {
    expiringDays: 30,
    expiringCriticalDays: 14,
    /** Clearinghouse query / drug test still pending after this many days in Hiring. */
    pendingDays: 5,
  },
  esign: {
    unsignedHours: 48,
    reminderCooldownHours: 24,
    viewedHours: 24,
    criticalUnsignedDays: 7,
  },
  team: {
    volumeDropShare: 0.3,
    volumeBaselineDays: 28,
    volumeWindowDays: 7,
    minBaselineCallsPerDay: 5,
    overdueCriticalDays: 3,
    notesRateMin: 0.6,
    notesDropPts: 20,
    capacityMaxOpen: 12,
  },
  active: {
    checkInGraceDays: 2,
    retentionCallDays: 3,
    negativeWindowDays: 30,
    negativeWords: ['pay', 'home time', 'home-time', 'hometime', 'quit', 'dispatcher', 'competitor', 'leaving', 'better offer'],
    winbackDays: 30,
  },
  data: {
    tasksOverdueMin: 3,
  },
  goals: {
    defaultMonthlyHires: 12,
  },
};
export type Thresholds = typeof THRESHOLDS;

export type Severity = 'critical' | 'warning' | 'opportunity';
export type Category = 'leads' | 'calls' | 'pipeline' | 'documents' | 'esign' | 'team' | 'drivers' | 'data';

export const SEVERITY_META: Record<Severity, { label: string; color: string; bg: string; icon: string; rank: number }> = {
  critical: { label: 'Critical', color: '#dc3c3d', bg: 'rgba(220,60,61,0.10)', icon: 'alert', rank: 0 },
  warning: { label: 'Warning', color: '#b07c00', bg: 'rgba(251,179,21,0.16)', icon: 'clock', rank: 1 },
  opportunity: { label: 'Opportunity', color: '#0a8a1e', bg: 'rgba(10,172,35,0.10)', icon: 'trendingUp', rank: 2 },
};
/** Status colours for good / warning / critical (always paired with an icon + label). */
export const STATUS_COLORS = { good: '#0aac23', warning: '#fbb315', critical: '#dc3c3d' };

export const CATEGORY_META: Record<Category, { label: string; icon: string }> = {
  leads: { label: 'Leads', icon: 'userPlus' },
  calls: { label: 'Calls & texts', icon: 'phone' },
  pipeline: { label: 'Pipeline', icon: 'columns' },
  documents: { label: 'Documents & compliance', icon: 'shield' },
  esign: { label: 'E-sign', icon: 'sign' },
  team: { label: 'Recruiters', icon: 'users' },
  drivers: { label: 'Active drivers', icon: 'truck' },
  data: { label: 'Data & system', icon: 'cpu' },
};

/** Categorical palette for charts, always used in this order. */
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'];
