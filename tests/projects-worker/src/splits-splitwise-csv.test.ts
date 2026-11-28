import {
  computeExpenseSplit,
} from "../../../apps/projects-worker/src/splits/math.js";
import {
  SplitwiseCsvError,
  mapCategory,
  parseCsv,
  parseSplitwiseCsv,
  rebuildRow,
  toSplitwiseCsv,
  type SplitwiseRow,
} from "../../../apps/projects-worker/src/splits/splitwise-csv.js";

const SAMPLE = [
  "Date,Description,Category,Cost,Currency,Alice,Bob,Carol",
  "",
  '2026-01-05,"Dinner, with wine",Dining out,60.00,USD,40.00,-20.00,-20.00',
  "2026-01-06,Taxi,Taxi,30.00,USD,-10.00,20.00,-10.00",
  "2026-01-07,Bob paid Alice,Payment,20.00,USD,-20.00,20.00,0.00",
  "",
  "2026-01-07,Total balance, , ,USD,10.00,20.00,-30.00",
].join("\r\n");

describe("Splitwise CSV parsing", () => {
  it("handles quotes, commas and CRLF", () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n1,2,3')).toEqual([
      ["a", "b, c", 'd "e"'],
      ["1", "2", "3"],
    ]);
  });

  it("reads members, rows, payments and the totals row", () => {
    const p = parseSplitwiseCsv(SAMPLE);
    expect(p.members).toEqual(["Alice", "Bob", "Carol"]);
    expect(p.rows).toHaveLength(3);
    expect(p.rows[0]).toMatchObject({ description: "Dinner, with wine", costCents: 6000, isPayment: false });
    expect(p.rows[2]!.isPayment).toBe(true);
    expect(p.totals.USD).toEqual({ Alice: 1000, Bob: 2000, Carol: -3000 });
    expect(p.warnings).toEqual([]);
  });

  it("rejects files that are not Splitwise exports", () => {
    expect(() => parseSplitwiseCsv("Name,Amount\nx,1")).toThrow(SplitwiseCsvError);
    expect(() => parseSplitwiseCsv("")).toThrow(SplitwiseCsvError);
  });

  it("skips rows it can't read and says why", () => {
    const p = parseSplitwiseCsv(
      "Date,Description,Category,Cost,Currency,A,B\nnot-a-date,X,General,1.00,USD,1.00,-1.00\n2026-01-01,Y,General,1.00,USD,abc,-1.00\n2026-01-01,Z,General,1.00,USD,5.00,-1.00",
    );
    expect(p.rows).toHaveLength(0);
    expect(p.warnings).toHaveLength(3);
  });

  it("maps Splitwise categories", () => {
    expect(mapCategory("Dining out")).toBe("food");
    expect(mapCategory("Groceries")).toBe("groceries");
    expect(mapCategory("Taxi")).toBe("transport");
    expect(mapCategory("Rent")).toBe("utilities");
    expect(mapCategory("Something odd")).toBe("general");
  });
});

describe("Rebuilding rows keeps every person's net exactly", () => {
  const id = (n: string) => `u_${n}`;
  const netOf = (row: SplitwiseRow) => {
    const r = rebuildRow(row, id);
    const out: Record<string, number> = {};
    if (r.kind === "payments") {
      for (const p of r.payments) {
        out[p.fromUserId] = (out[p.fromUserId] ?? 0) + p.amountCents;
        out[p.toUserId] = (out[p.toUserId] ?? 0) - p.amountCents;
      }
    } else {
      const split = computeExpenseSplit(r.amountCents, "exact", r.participants, r.payers);
      if (!split.ok) throw new Error(split.message);
      for (const p of split.payers) out[p.userId] = (out[p.userId] ?? 0) + p.paidCents;
      for (const s of split.shares) out[s.userId] = (out[s.userId] ?? 0) - s.owedCents;
    }
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== 0));
  };
  const expected = (row: SplitwiseRow) =>
    Object.fromEntries(Object.entries(row.nets).filter(([, v]) => v !== 0).map(([n, v]) => [id(n), v]));

  it("for every row in the sample", () => {
    for (const row of parseSplitwiseCsv(SAMPLE).rows) expect(netOf(row)).toEqual(expected(row));
  });

  it("for 200 random rows, including several gainers and cost below the gains", () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    for (let t = 0; t < 200; t++) {
      const people = ["A", "B", "C", "D", "E"].slice(0, 2 + rnd(4));
      const nets: Record<string, number> = {};
      let sum = 0;
      people.slice(0, -1).forEach((p) => {
        const v = rnd(20001) - 10000;
        nets[p] = v;
        sum += v;
      });
      nets[people.at(-1)!] = -sum;
      const gains = Object.values(nets).filter((v) => v > 0).reduce((a, b) => a + b, 0);
      if (gains === 0) continue;
      const row: SplitwiseRow = {
        line: t,
        date: "2026-01-01",
        description: "x",
        category: rnd(5) === 0 ? "Payment" : "General",
        costCents: rnd(2) ? gains + rnd(5000) : Math.max(1, gains - rnd(gains)),
        currency: "USD",
        isPayment: false,
        nets,
      };
      row.isPayment = row.category === "Payment";
      expect(netOf(row)).toEqual(expected(row));
    }
  });
});

describe("Splitwise-format export", () => {
  it("writes a file the parser reads back with the same balances", () => {
    const csv = toSplitwiseCsv(
      [
        { userId: "a", name: "Ann" },
        { userId: "b", name: 'Bo "B"' },
      ],
      [
        { date: "2026-02-02", description: "Pizza, large", category: "food", amountCents: 2000, currency: "EUR", nets: { a: 1000, b: -1000 } },
        { date: "2026-02-03", description: "Bo paid Ann", category: "payment", amountCents: 1000, currency: "EUR", nets: { b: 1000, a: -1000 } },
      ],
    );
    const p = parseSplitwiseCsv(csv);
    expect(p.members).toEqual(["Ann", 'Bo "B"']);
    expect(p.rows.map((r) => r.isPayment)).toEqual([false, true]);
    expect(p.totals.EUR).toEqual({ Ann: 0, 'Bo "B"': 0 });
  });
});
