/* The questions recruiters ask on a call. Answers update the lead and its quality rating (see fromScreening). */
export const SCREENING = [
  { key: 'cdl', label: 'CDL', options: ['Class A', 'Class B', 'None'] },
  { key: 'years', label: 'Experience', options: ['Under 1 yr', '1–2 yrs', '3+ yrs'] },
  { key: 'route', label: 'Wants', options: ['OTR', 'Regional', 'Local'] },
  { key: 'accidents', label: 'Accidents, last 3 yrs', options: ['None', '1', '2+'] },
  { key: 'start', label: 'Can start', options: ['Now', '2 weeks', 'Later'] },
];
export const screeningNotes = (answers: Record<string, string>) => SCREENING.filter((q) => answers[q.key]).map((q) => `${q.label}: ${answers[q.key]}`).join('\n');
