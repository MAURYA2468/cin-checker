// Code tables only. Verify against MCA records before relying on them.
export const STATES = {
  AN: 'Andaman and Nicobar Islands', AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam',
  BR: 'Bihar', CH: 'Chandigarh', CT: 'Chhattisgarh', DL: 'Delhi', GA: 'Goa', GJ: 'Gujarat',
  HP: 'Himachal Pradesh', HR: 'Haryana', JH: 'Jharkhand', JK: 'Jammu and Kashmir', KA: 'Karnataka',
  KL: 'Kerala', LD: 'Lakshadweep', LH: 'Ladakh', MH: 'Maharashtra', ML: 'Meghalaya', MN: 'Manipur',
  MP: 'Madhya Pradesh', MZ: 'Mizoram', NL: 'Nagaland', OR: 'Odisha', PB: 'Punjab', PY: 'Puducherry',
  RJ: 'Rajasthan', SK: 'Sikkim', TG: 'Telangana', TN: 'Tamil Nadu', TR: 'Tripura', UP: 'Uttar Pradesh',
  WB: 'West Bengal', PN: 'Maharashtra (ROC Pune)', TZ: 'Tamil Nadu (ROC Coimbatore)',
  UR: 'Uttarakhand', UT: 'Uttarakhand'
};

// Accepted, but shown with a warning.
export const UNCONFIRMED_STATES = {
  DC: 'Delhi (ROC Delhi-II)', MR: 'Maharashtra (ROC Mumbai-II)', ME: 'Maharashtra (ROC Nagpur)',
  UW: 'Uttar Pradesh (ROC UP-II)', WR: 'West Bengal (ROC Kolkata-II)', OD: 'Odisha', TS: 'Telangana',
  CG: 'Chhattisgarh', DD: 'Daman and Diu', DN: 'Dadra and Nagar Haveli'
};

export const TYPES = {
  PLC: 'Public limited company', PTC: 'Private limited company', OPC: 'One person company',
  NPL: 'Section 8 (not-for-profit) company', GOI: 'Central government company',
  SGC: 'State government company', FTC: 'Private subsidiary of a foreign company',
  FLC: 'Public foreign subsidiary or financial lease company (sources differ)',
  GAP: 'Public company limited by guarantee', GAT: 'Private company limited by guarantee',
  ULL: 'Public unlimited company', ULT: 'Private unlimited company'
};
