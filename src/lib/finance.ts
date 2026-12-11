export interface PaymentSplit {
  commission: number;
  organizer: number;
}

export interface BalanceInput {
  gross: number;
  commission: number;
  pending: number;
  paid: number;
}

export const splitPaymentAmount = (amount: number, commissionRate: number): PaymentSplit => {
  const commission = Math.round(amount * commissionRate / 100);
  return { commission, organizer: amount - commission };
};

export const getAvailableBalance = ({ gross, commission, pending, paid }: BalanceInput): number =>
  gross - commission - pending - paid;

export const canWithdraw = (amount: number, available: number): boolean =>
  Number.isInteger(amount) && amount > 0 && amount <= available;
