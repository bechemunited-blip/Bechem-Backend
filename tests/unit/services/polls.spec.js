// tests/unit/services/polls.spec.js
// Edge-case unit tests for polls, voting, results visibility
"use strict";

const { ServiceBroker } = require("moleculer");

// ── Sanity mock ──────────────────────────────────────────────
const mockSanity = {
  fetch: jest.fn(),
  create: jest.fn(),
  patch: jest.fn(() => ({
    set: jest.fn().mockReturnThis(),
    inc: jest.fn().mockReturnThis(),
    commit: jest.fn().mockResolvedValue({}),
  })),
  delete: jest.fn().mockResolvedValue({}),
  getDocument: jest.fn(),
  transaction: jest.fn(() => ({
    create: jest.fn().mockReturnThis(),
    patch: jest.fn(() => ({
      set: jest.fn().mockReturnThis(),
      inc: jest.fn().mockReturnThis(),
    })),
    commit: jest.fn().mockResolvedValue({}),
  })),
};

jest.mock("../../../config/sanity", () => mockSanity);

// ── Helpers ──────────────────────────────────────────────────
const makePoll = (overrides = {}) => ({
  _id: "poll-1",
  _type: "poll",
  question: "Who is the best player?",
  options: [
    { _key: "option_0", key: "option_0", text: "Player A", voteCount: 0 },
    { _key: "option_1", key: "option_1", text: "Player B", voteCount: 0 },
  ],
  type: "single_choice",
  totalVotes: 0,
  status: "active",
  expiresAt: null,
  showResultsBeforeEnd: false,
  createdBy: "admin-1",
  ...overrides,
});

// ── Bootstrap ────────────────────────────────────────────────
let broker;

beforeAll(async () => {
  broker = new ServiceBroker({ logger: false });
  broker.createService(require("../../../services/polls.service"));
  await broker.start();
});

afterAll(() => broker.stop());

beforeEach(() => jest.clearAllMocks());

// ═════════════════════════════════════════════════════════════
// GET — results visibility rules
// ═════════════════════════════════════════════════════════════

describe("polls.get", () => {
  test("hides vote counts on active poll when showResultsBeforeEnd=false", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePoll({
        showResultsBeforeEnd: false,
        status: "active",
        options: [
          { _key: "option_0", key: "option_0", text: "A", voteCount: 10 },
          { _key: "option_1", key: "option_1", text: "B", voteCount: 5 },
        ],
        totalVotes: 15,
      })
    );

    const result = await broker.call(
      "polls.get",
      { id: "poll-1" },
      { meta: { user: null } } // non-admin
    );

    // Vote counts should be stripped
    result.data.options.forEach((opt) => {
      expect(opt.voteCount).toBeUndefined();
    });
    expect(result.data.totalVotes).toBeUndefined();
  });

  test("shows vote counts to admin even when showResultsBeforeEnd=false", async () => {
    const pollData = makePoll({
      showResultsBeforeEnd: false,
      status: "active",
      options: [
        { _key: "option_0", key: "option_0", text: "A", voteCount: 10 },
      ],
      totalVotes: 10,
    });
    mockSanity.getDocument.mockResolvedValueOnce(pollData);

    const result = await broker.call(
      "polls.get",
      { id: "poll-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );

    expect(result.data.options[0].voteCount).toBe(10);
  });

  test("returns 404 for non-existent poll", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(null);
    await expect(
      broker.call("polls.get", { id: "nope" })
    ).rejects.toThrow(/not found/i);
  });
});

// ═════════════════════════════════════════════════════════════
// VOTE — validation edge cases
// ═════════════════════════════════════════════════════════════

describe("polls.vote", () => {
  test("rejects vote on non-active poll", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll({ status: "closed" }));
    await expect(
      broker.call(
        "polls.vote",
        { id: "poll-1", selectedOptions: ["option_0"] },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/not accepting/i);
  });

  test("rejects vote on expired poll", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePoll({ expiresAt: "2020-01-01T00:00:00Z" })
    );
    await expect(
      broker.call(
        "polls.vote",
        { id: "poll-1", selectedOptions: ["option_0"] },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/expired/i);
  });

  test("rejects multiple selections on single_choice poll", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll({ type: "single_choice" }));
    await expect(
      broker.call(
        "polls.vote",
        { id: "poll-1", selectedOptions: ["option_0", "option_1"] },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/single choice/i);
  });

  test("rejects invalid option key", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll());
    await expect(
      broker.call(
        "polls.vote",
        { id: "poll-1", selectedOptions: ["option_99"] },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/invalid option/i);
  });

  test("rejects double vote by same user", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll());
    // User already voted
    mockSanity.fetch.mockResolvedValueOnce({
      _id: "vote-1",
      userId: "user-1",
      selectedOptions: ["option_0"],
    });

    await expect(
      broker.call(
        "polls.vote",
        { id: "poll-1", selectedOptions: ["option_0"] },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/already voted/i);
  });

  test("accepts valid single-choice vote and uses transaction", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll());
    // No existing vote
    mockSanity.fetch.mockResolvedValueOnce(null);

    const txMock = {
      create: jest.fn().mockReturnThis(),
      patch: jest.fn(() => ({
        set: jest.fn().mockReturnThis(),
        inc: jest.fn().mockReturnThis(),
      })),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.transaction.mockReturnValueOnce(txMock);

    const result = await broker.call(
      "polls.vote",
      { id: "poll-1", selectedOptions: ["option_0"] },
      { meta: { user: { id: "user-1" } } }
    );

    expect(result.success).toBe(true);
    expect(txMock.create).toHaveBeenCalled();
    expect(txMock.commit).toHaveBeenCalled();
  });

  test("allows multiple selections on multiple_choice poll", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll({ type: "multiple_choice" }));
    mockSanity.fetch.mockResolvedValueOnce(null);

    const txMock = {
      create: jest.fn().mockReturnThis(),
      patch: jest.fn(() => ({
        set: jest.fn().mockReturnThis(),
        inc: jest.fn().mockReturnThis(),
      })),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.transaction.mockReturnValueOnce(txMock);

    const result = await broker.call(
      "polls.vote",
      { id: "poll-1", selectedOptions: ["option_0", "option_1"] },
      { meta: { user: { id: "user-1" } } }
    );

    expect(result.success).toBe(true);
    expect(result.selectedOptions).toEqual(["option_0", "option_1"]);
  });
});

// ═════════════════════════════════════════════════════════════
// RESULTS — access control
// ═════════════════════════════════════════════════════════════

describe("polls.results", () => {
  test("blocks results on active poll with showResultsBeforeEnd=false (non-admin)", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePoll({ status: "active", showResultsBeforeEnd: false })
    );
    await expect(
      broker.call(
        "polls.results",
        { id: "poll-1" },
        { meta: { user: { id: "user-1", role: "fan" } } }
      )
    ).rejects.toThrow(/not available/i);
  });

  test("allows results on closed poll", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll({ status: "closed" }));
    const result = await broker.call(
      "polls.results",
      { id: "poll-1" },
      { meta: { user: { id: "user-1", role: "fan" } } }
    );
    expect(result.success).toBe(true);
    expect(result.data.options).toBeDefined();
  });

  test("allows results when poll is expired even if still 'active'", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePoll({
        status: "active",
        expiresAt: "2020-01-01T00:00:00Z",
        showResultsBeforeEnd: false,
      })
    );
    const result = await broker.call(
      "polls.results",
      { id: "poll-1" },
      { meta: { user: { id: "user-1", role: "fan" } } }
    );
    expect(result.success).toBe(true);
  });

  test("admin can always see results", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePoll({ status: "active", showResultsBeforeEnd: false })
    );
    const result = await broker.call(
      "polls.results",
      { id: "poll-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.success).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════
// UPDATE — closed poll guard
// ═════════════════════════════════════════════════════════════

describe("polls.update", () => {
  test("rejects update on closed poll", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll({ status: "closed" }));
    await expect(
      broker.call(
        "polls.update",
        { id: "poll-1", question: "New Q?" },
        { meta: { user: { id: "admin-1", role: "admin" } } }
      )
    ).rejects.toThrow(/closed/i);
  });
});

// ═════════════════════════════════════════════════════════════
// CLOSE — idempotency
// ═════════════════════════════════════════════════════════════

describe("polls.close", () => {
  test("is idempotent — closing already-closed returns success", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePoll({ status: "closed" }));
    const result = await broker.call(
      "polls.close",
      { id: "poll-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.success).toBe(true);
    expect(result.message).toMatch(/already closed/i);
  });
});

// ═════════════════════════════════════════════════════════════
// CREATE — option limits
// ═════════════════════════════════════════════════════════════

describe("polls.create", () => {
  test("rejects poll with fewer than 2 options", async () => {
    await expect(
      broker.call(
        "polls.create",
        { question: "One option?", options: ["Only this"] },
        { meta: { user: { id: "admin-1", role: "admin" } } }
      )
    ).rejects.toThrow();
  });

  test("rejects poll with more than 10 options", async () => {
    const opts = Array.from({ length: 11 }, (_, i) => `Option ${i}`);
    await expect(
      broker.call(
        "polls.create",
        { question: "Too many?", options: opts },
        { meta: { user: { id: "admin-1", role: "admin" } } }
      )
    ).rejects.toThrow();
  });

  test("creates poll with exactly 2 options", async () => {
    mockSanity.create.mockResolvedValueOnce(makePoll());
    const result = await broker.call(
      "polls.create",
      { question: "A or B?", options: ["A", "B"] },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.success).toBe(true);
  });

  test("initializes voteCount to 0 for all options", async () => {
    mockSanity.create.mockResolvedValueOnce(makePoll());
    await broker.call(
      "polls.create",
      { question: "Test?", options: ["X", "Y", "Z"] },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    const createdDoc = mockSanity.create.mock.calls[0][0];
    createdDoc.options.forEach((opt) => {
      expect(opt.voteCount).toBe(0);
    });
  });
});
