/* Local demo data so the Anna workspace renders fully without a backend.
   Shapes mirror backend/app/anna (matcher, portfolio, metrics endpoints). */

export const DEMO_CARRIERS = ['GRAND ONE LLC', 'DT NATIONAL', 'MIDWEST FREIGHT LINES', 'BLUE RIDGE CARRIERS'];

export function demoMatch(profile: any) {
  const exp = profile?.cdl?.experienceYears ?? 4;
  return {
    profile,
    match: {
      top: { carrierId: 'c1', carrierName: 'GRAND ONE LLC' },
      summary: { eligible: 2, needsData: 1, ineligible: 1, nearMisses: [{ carrierId: 'c4', carrierName: 'BLUE RIDGE CARRIERS', reason: 'Experience: has ' + exp + ' yrs, below the required 5.' }] },
      matches: [
        { carrierId: 'c1', carrierName: 'GRAND ONE LLC', status: 'ELIGIBLE', fitScore: 92, scoreBreakdown: { experienceMargin: 80, cleanRecordMargin: 100, endorsementsMatch: 100 }, reasons: [], fitSummary: `${exp} yrs experience vs 2 required · clean driving & safety record · holds required endorsement (H)`, nearMiss: null },
        { carrierId: 'c2', carrierName: 'DT NATIONAL', status: 'ELIGIBLE', fitScore: 78, scoreBreakdown: { experienceMargin: 60, cleanRecordMargin: 85 }, reasons: [], fitSummary: `${exp} yrs experience · violations within this carrier's limits · CDL valid 540 days`, nearMiss: null },
        { carrierId: 'c3', carrierName: 'MIDWEST FREIGHT LINES', status: 'NEEDS_DATA', fitScore: 0, scoreBreakdown: {}, reasons: ['PSP crashes: no data on file yet.', 'Insurance auto-liability: no data on file yet.'], fitSummary: null, nearMiss: null },
        { carrierId: 'c4', carrierName: 'BLUE RIDGE CARRIERS', status: 'INELIGIBLE', fitScore: 0, scoreBreakdown: {}, reasons: ['Experience: has ' + exp + ' yrs, below the required 5.'], fitSummary: null, nearMiss: 'Experience: has ' + exp + ' yrs, below the required 5.' },
      ],
    },
    source: 'heuristic',
  };
}

export const SAMPLE_LEAD = {
  name: 'Marcus Bell', age: 41, phone: '+1 469-555-0188', email: 'marcus.bell@example.com',
  notes: 'Drove for Swift 2018-2023, Class A, hazmat + tanker endorsements. Clean MVR, no accidents. Looking for OTR dry van.',
  cdl: { class: 'A', endorsements: ['H', 'N'], experienceYears: 5, type: 'company', expiresInDays: 480 },
  mvr: { movingViolations: 0, accidents: 0, dui: 0 }, psp: { crashes: 0, oosInspections: 0 },
};
