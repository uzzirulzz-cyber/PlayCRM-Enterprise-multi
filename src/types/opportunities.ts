export const OPPORTUNITY_LANES = [
  'Qualification 01',
  'Qualification 02',
  'Qualification 03',
  'Qualification 04',
  'Qualification 05',
  'Qualification 06',
  'Qualification 07',
  'Qualification 08',
  'Qualification 09',
  'Qualification 10',
] as const;
export const OPPORTUNITY_GATES = [
  'Authorized platform account',
  'Exact bid fee or Connects',
  'Buyer and account eligibility',
  'Matching verified proof and named team',
  'Platform-only or official RFP channel',
  'Cleared-cash-only rule',
  'No currency conversion or projected revenue',
  'Named personnel answer personally',
  'RFP legal, delivery and reference eligibility',
] as const;
export type OpportunityStage = 'queued' | 'screened' | 'ready' | 'sent' | 'won' | 'settled';
export type OpportunityGateEvidence = {
  status: 'pass' | 'fail' | 'unknown' | 'na';
  pass: boolean;
  evidence: string;
  checkedAt: string;
};
export type SourceObservation = {
  sourceKind: 'official-rfp' | 'authorized-platform-feed' | 'buyer-invitation';
  authorizationRef: string;
  evidenceRef: string;
  observedAt: string;
  expiresAt: string;
};
export type OpportunityInput = {
  sourceObservation?: SourceObservation;
  platform: string;
  listingId: string;
  url: string;
  title: string;
  kind: 'marketplace' | 'rfp' | 'invitation';
  account: string;
  listingOpen: boolean | null;
  fee: number | null;
  feeUnit: string;
  personnel: string;
  channel: 'platform' | 'official-rfp' | 'none';
  deadline: string;
  deadlineDetail: string;
  owner: string;
  gates: OpportunityGateEvidence[];
  scope: string;
  milestones: string;
  proposedPrice: string;
  nextAction: string;
  nextActionDate: string;
};
export type GateAssessment = { gate: string; pass: boolean; blocker: string };
export type OpportunityAssessment = {
  gates: GateAssessment[];
  ready: boolean;
  blocker: string;
  owner: string;
  nextAction: string;
  nextActionDate: string;
  dueSoon: boolean;
};
export type OwnerEvent = {
  stage: 'ready' | 'sent' | 'won' | 'settled';
  actor: string;
  at: string;
  evidence: string;
};
export type Settlement = {
  paymentId: number;
  dealId: number;
  receipt: string;
  ledgerReference: string;
  amount: number;
  currency: string;
  confirmedBy: string;
};
export type OpportunityRow = {
  id: string;
  lane: number;
  input: OpportunityInput;
  stage: OpportunityStage;
  assessment: OpportunityAssessment | null;
  lastCycleSlot: string | null;
  stalledCycles: number;
  proposalId: string | null;
  wonRef: string | null;
  linkedDealId: number | null;
  settlement: Settlement | null;
  ownerEvents: OwnerEvent[];
  version: number;
};
export type OpportunityBoard = {
  lanes: { name: string; index: number; screened: number; screenedThisCycle: number; pending: number }[];
  items: OpportunityRow[];
  report: {
    screened: number;
    screenedThisCycle: number;
    draftQueue: {
      id: string;
      title: string;
      url: string;
      owner: string;
      action: 'prepare_draft' | 'owner_review';
      deadline: string;
    }[];
    submitted: { id: string; proposalId: string }[];
    won: { id: string; wonRef: string }[];
    settled: { id: string; settlement: Settlement }[];
    stalled: { id: string; cycles: number; blocker: string; owner: string }[];
    deadlines: { id: string; deadline: string; title: string; detail: string }[];
  };
};
