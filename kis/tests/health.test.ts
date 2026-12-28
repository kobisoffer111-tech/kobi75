import { expect, it } from "vitest";
import { health } from "../src/lib/engine/health";
import { run, snap, state, tx } from "./helpers";
it("מדדי מצב מחושבים מחודשים מלאים בלבד", () => {
  const { ctx, o } = run(state({ snapshots: [snap("2026-03-05", 3_000_000)], transactions: [tx("bank", "2026-02-01", "משכורת", 1_000_000), tx("bank", "2026-02-02", "שכר דירה", -400_000), tx("bank", "2026-02-03", "העברה לחיסכון", -200_000, { kind: "savings" }), tx("bank", "2026-02-10", "שופרסל", -100_000), tx("cal", "2026-03-04", "KSP", -300_000), tx("bank", "2026-03-03", "שכר דירה", -999_000)] }), "2026-03-05");
  const m = Object.fromEntries(health(ctx, o).map((x) => [x.id, x]));
  expect(m.saving.value).toBe("20%"); expect(m.fixed.value).toBe("40%"); expect(m.credit.value).toBe("20%"); expect(m.cushion.value).toBe("5.4 חודשים"); expect(m.cushion.level).toBe("good");
});
it("בלי נתונים אין מדדים", () => { const { ctx, o } = run(state({ accounts: [] }), "2026-03-05"); expect(health(ctx, o)).toEqual([]); });
