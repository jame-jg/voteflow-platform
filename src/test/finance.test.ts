import { describe, expect, it } from "vitest";
import { canWithdraw, getAvailableBalance, splitPaymentAmount } from "@/lib/finance";

describe("organizer finance rules", () => {
  it("uses the negotiated commission rate for each payment", () => {
    expect(splitPaymentAmount(1000, 12.5)).toEqual({ commission: 125, organizer: 875 });
    expect(splitPaymentAmount(1000, 20)).toEqual({ commission: 200, organizer: 800 });
  });

  it("rounds commission to a whole currency unit like the database", () => {
    expect(splitPaymentAmount(100, 7.5)).toEqual({ commission: 8, organizer: 92 });
  });

  it("reserves pending and approved withdrawals and subtracts paid withdrawals", () => {
    expect(getAvailableBalance({ gross: 10000, commission: 1250, pending: 1000, paid: 2000 })).toBe(5750);
  });

  it("allows only positive whole amounts within the available balance", () => {
    expect(canWithdraw(5750, 5750)).toBe(true);
    expect(canWithdraw(5751, 5750)).toBe(false);
    expect(canWithdraw(0, 5750)).toBe(false);
    expect(canWithdraw(10.5, 5750)).toBe(false);
  });
});
