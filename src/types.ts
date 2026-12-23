export type User = {
  id: string;
  credentialId: string;
  name: string;
  avatarColor: string;
  profilePhoto?: string;
  mustChangePassword?: boolean;
  hasMpin?: boolean;
  /** Your own notes for "What was it for?". Null until you change them. */
  quickNotes?: string[] | null;
  onboardingStep?: 'change_password' | 'create_mpin' | 'complete';
};

export type Share = { userId: string; name: string; amount: number; initiator: boolean };

/** Money one person (payee) lent to another (payer). */
export type Lend = {
  id: string;
  initiatorId: string;
  initiatorName: string;
  payerId: string;
  payerName: string;
  payeeId: string;
  payeeName: string;
  amount: number;
  purpose: string;
  kind: 'lend' | 'split';
  splitId?: string | null;
  splitCount?: number | null;
  totalAmount?: number | null;
  splitMode?: 'equal' | 'manual' | null;
  splitBreakdown?: Share[];
  status: 'pending' | 'verified' | 'discarded';
  createdAt: string;
  verifiedAt?: string | null;
  discardedAt?: string | null;
};

export type LedgerItem = { personId: string; name: string; avatarColor: string; amount: number };

export type ConnectionRequest = {
  id: string;
  /** The other side of the request, whoever sent it. */
  person: User;
  outgoing: boolean;
  createdAt: string;
};

export type Bootstrap = {
  revision: number;
  user: User;
  payments: { incoming: Lend[]; outgoing: Lend[] };
  transactions: Lend[];
  ledger: LedgerItem[];
  totals: { owedToYou: number; youOwe: number };
  connections: (User & { connectedAt: string })[];
  connectionRequests: ConnectionRequest[];
};
