/*
 * Test data. Entirely made up.
 *
 * The app ships with no personal data (see seed.js), so the tests need their
 * own. These numbers are invented and deliberately round, which makes the
 * expected values in tests.js readable: $100,000 salary, 3% automatic and a
 * 4% match come to exactly $7,000, and you can check that in your head.
 *
 * The shape mirrors real use on purpose, so the awkward cases are covered:
 *   - mixed annual and quarterly periods
 *   - a period where an account simply wasn't recorded (2022)
 *   - an account recorded as a genuine zero (savings in 2023)
 *   - a vehicle bought with a loan, so liquidity and debt both move
 */

const FIXTURE = {
  schemaVersion: SCHEMA_VERSION,

  categories: [
    { id: 'cash',         label: 'Cash',         kind: 'asset'     },
    { id: 'retirement',   label: 'Retirement',   kind: 'asset'     },
    { id: 'investments',  label: 'Investments',  kind: 'asset'     },
    { id: 'other_assets', label: 'Other Assets', kind: 'asset'     },
    { id: 'debt',         label: 'Debt',         kind: 'liability' },
  ],

  accounts: [
    { id: 'checking',  name: 'Checking',  category: 'cash',         isLiquid: true  },
    { id: 'savings',   name: 'Savings',   category: 'cash',         isLiquid: true  },
    { id: 'k401',      name: '401(k)',    category: 'retirement',   isLiquid: false },
    { id: 'roth',      name: 'Roth IRA',  category: 'retirement',   isLiquid: false },
    { id: 'brokerage', name: 'Brokerage', category: 'investments',  isLiquid: true  },
    { id: 'vehicle',   name: 'Vehicle',   category: 'other_assets', isLiquid: false },
    { id: 'auto_loan', name: 'Auto loan', category: 'debt',         isLiquid: false },
  ],

  // Annual history, then a switch to quarterly -- the same shape as real use
  periods: [
    { id: '2022',   label: '2022',          date: '2022-12-31', granularity: 'annual'    },
    { id: '2023',   label: '2023',          date: '2023-12-31', granularity: 'annual'    },
    { id: '2024',   label: '2024',          date: '2024-12-31', granularity: 'annual'    },
    { id: '2025Q1', label: 'Jan 2025 (Q1)', date: '2025-01-01', granularity: 'quarterly' },
  ],

  balances: {
    // Only the vehicle existed. Everything else is UNRECORDED, not zero.
    '2022': { vehicle: D(1000) },

    // savings is a recorded zero: the account existed and held nothing
    '2023': {
      checking: D(5000), savings: D(0), k401: D(0), roth: D(4000),
      brokerage: D(3000), vehicle: D(1000), auto_loan: D(0),
    },
    // assets 13,000 | liabilities 0 | net worth 13,000

    '2024': {
      checking: D(6000), savings: D(2000), k401: D(1000), roth: D(5000),
      brokerage: D(4000), vehicle: D(1000), auto_loan: D(0),
    },
    // assets 19,000 | liabilities 0 | net worth 19,000

    // Bought a car with a loan: assets jump, but so does debt
    '2025Q1': {
      checking: D(7000), savings: D(3000), k401: D(2000), roth: D(6000),
      brokerage: D(5000), vehicle: D(20000), auto_loan: D(18000),
    },
    // assets 43,000 | liabilities 18,000 | net worth 25,000
    // liquid assets 15,000 (checking + savings + brokerage)
  },

  compensation: [
    {
      id: 'acme_2024',
      effectiveDate: '2024-06-01',
      company: 'Acme',
      jobTitle: 'Engineer',
      employmentType: 'Full-Time',
      baseSalary: D(100000),
      employeeContribPct: 0.08,   // above the cap, so the full match is captured
      employerAutoPct: 0.03,      // 3,000
      employerMatchCapPct: 0.04,  // 4,000
      employerMatchRate: 1.0,     // dollar for dollar
      payType: 'salary',
      hourlyRate: 0,
      hoursPerWeek: 0,
      endDate: null,              // still the current job
      notes: '',
    },
  ],

  incomeEvents: [
    { id: 'bonus_2024', date: '2024-03-01', type: 'bonus', amount: D(10000), notes: 'Annual bonus' },
  ],

  contributions: {},
  periodNotes: { '2025Q1': 'Bought a car' },
  meta: { lastExport: null },
};
