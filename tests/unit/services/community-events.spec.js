// tests/unit/services/community-events.spec.js
// Edge-case unit tests for community events (RSVP, waitlist, capacity)
"use strict";

const { ServiceBroker } = require("moleculer");

// ── Sanity mock ──────────────────────────────────────────────
const mockSanity = {
  fetch: jest.fn(),
  create: jest.fn(),
  patch: jest.fn(() => ({
    set: jest.fn().mockReturnThis(),
    inc: jest.fn().mockReturnThis(),
    dec: jest.fn().mockReturnThis(),
    commit: jest.fn().mockResolvedValue({}),
  })),
  delete: jest.fn().mockResolvedValue({}),
  getDocument: jest.fn(),
  transaction: jest.fn(),
};

jest.mock("../../../config/sanity", () => mockSanity);

// ── Helpers ──────────────────────────────────────────────────
const makeEvent = (overrides = {}) => ({
  _id: "evt-1",
  _type: "communityEvent",
  title: "Fan Meetup",
  description: "Monthly fan gathering",
  eventDate: "2026-04-15T18:00:00Z",
  status: "upcoming",
  capacity: 50,
  attendeeCount: 0,
  waitlistCount: 0,
  waitlistEnabled: false,
  rsvpDeadline: null,
  ...overrides,
});

// ── Bootstrap ────────────────────────────────────────────────
let broker;

beforeAll(async () => {
  broker = new ServiceBroker({ logger: false });
  broker.createService(require("../../../services/community-events.service"));
  await broker.start();
});

afterAll(() => broker.stop());

beforeEach(() => jest.clearAllMocks());

// ═════════════════════════════════════════════════════════════
// GET
// ═════════════════════════════════════════════════════════════

describe("community-events.get", () => {
  test("returns 404 for non-existent event", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(null);
    await expect(
      broker.call("community-events.get", { id: "nope" })
    ).rejects.toThrow(/not found/i);
  });

  test("returns 404 if _type mismatch", async () => {
    mockSanity.getDocument.mockResolvedValueOnce({ _id: "x", _type: "fanPost" });
    await expect(
      broker.call("community-events.get", { id: "x" })
    ).rejects.toThrow(/not found/i);
  });
});

// ═════════════════════════════════════════════════════════════
// UPDATE — cancelled event guard
// ═════════════════════════════════════════════════════════════

describe("community-events.update", () => {
  test("rejects update on cancelled event", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeEvent({ status: "cancelled" }));
    await expect(
      broker.call(
        "community-events.update",
        { id: "evt-1", title: "New Title" },
        { meta: { user: { id: "admin-1", role: "admin" } } }
      )
    ).rejects.toThrow(/cancelled/i);
  });

  test("only patches defined fields", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeEvent());
    const patchChain = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue(makeEvent({ title: "Updated" })),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    await broker.call(
      "community-events.update",
      { id: "evt-1", title: "Updated" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );

    // Should only have { title: "Updated" }, not description, location etc.
    const patchArg = patchChain.set.mock.calls[0][0];
    expect(patchArg).toEqual({ title: "Updated" });
  });
});

// ═════════════════════════════════════════════════════════════
// CANCEL — idempotency
// ═════════════════════════════════════════════════════════════

describe("community-events.cancel", () => {
  test("is idempotent — cancelling already-cancelled returns success", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeEvent({ status: "cancelled" }));
    const result = await broker.call(
      "community-events.cancel",
      { id: "evt-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.success).toBe(true);
    expect(result.message).toMatch(/already cancelled/i);
  });
});

// ═════════════════════════════════════════════════════════════
// RSVP — capacity, waitlist, deadline
// ═════════════════════════════════════════════════════════════

describe("community-events.rsvp", () => {
  test("rejects RSVP to cancelled event", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeEvent({ status: "cancelled" }));
    await expect(
      broker.call(
        "community-events.rsvp",
        { id: "evt-1", status: "attending" },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/cancelled/i);
  });

  test("rejects RSVP to completed event", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeEvent({ status: "completed" }));
    await expect(
      broker.call(
        "community-events.rsvp",
        { id: "evt-1", status: "attending" },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/ended/i);
  });

  test("rejects RSVP after deadline", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makeEvent({ rsvpDeadline: "2020-01-01T00:00:00Z" })
    );
    await expect(
      broker.call(
        "community-events.rsvp",
        { id: "evt-1", status: "attending" },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/deadline/i);
  });

  test("places on waitlist when at capacity and waitlist enabled", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makeEvent({
        capacity: 10,
        attendeeCount: 10,
        waitlistEnabled: true,
      })
    );
    // No existing RSVP
    mockSanity.fetch.mockResolvedValueOnce(null);
    // create new RSVP
    mockSanity.create.mockResolvedValueOnce({ _id: "rsvp-1" });
    // inc waitlistCount
    const patchChain = {
      inc: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-events.rsvp",
      { id: "evt-1", status: "attending" },
      { meta: { user: { id: "user-new" } } }
    );
    expect(result.status).toBe("waitlist");
    expect(result.message).toMatch(/waitlist/i);
  });

  test("rejects when at capacity and waitlist disabled", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makeEvent({
        capacity: 10,
        attendeeCount: 10,
        waitlistEnabled: false,
      })
    );
    // No existing RSVP
    mockSanity.fetch.mockResolvedValueOnce(null);

    await expect(
      broker.call(
        "community-events.rsvp",
        { id: "evt-1", status: "attending" },
        { meta: { user: { id: "user-new" } } }
      )
    ).rejects.toThrow(/capacity/i);
  });

  test("allows RSVP as 'maybe' even at capacity (no seat reserved)", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makeEvent({ capacity: 10, attendeeCount: 10, waitlistEnabled: false })
    );
    // No existing RSVP
    mockSanity.fetch.mockResolvedValueOnce(null);
    mockSanity.create.mockResolvedValueOnce({ _id: "rsvp-1" });

    // "maybe" doesn't check capacity — it's only checked for "attending"
    const result = await broker.call(
      "community-events.rsvp",
      { id: "evt-1", status: "maybe" },
      { meta: { user: { id: "user-maybe" } } }
    );
    expect(result.success).toBe(true);
    expect(result.status).toBe("maybe");
  });
});

// ═════════════════════════════════════════════════════════════
// CANCEL RSVP — waitlist promotion
// ═════════════════════════════════════════════════════════════

describe("community-events.cancelRsvp", () => {
  test("returns 404 when no RSVP exists", async () => {
    mockSanity.fetch.mockResolvedValueOnce(null);
    await expect(
      broker.call(
        "community-events.cancelRsvp",
        { id: "evt-1" },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/no rsvp found/i);
  });

  test("promotes next waitlisted user when attending cancels", async () => {
    // Existing RSVP
    mockSanity.fetch.mockResolvedValueOnce({
      _id: "rsvp-1",
      status: "attending",
      eventId: "evt-1",
      userId: "user-1",
    });
    // delete RSVP
    mockSanity.delete.mockResolvedValueOnce({});
    // dec attendeeCount
    const patchDec = {
      dec: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchDec);
    // Next waitlisted user query
    mockSanity.fetch.mockResolvedValueOnce({
      _id: "rsvp-waitlist",
      userId: "user-waitlisted",
      status: "waitlist",
    });
    // Patch waitlisted → attending
    mockSanity.patch.mockReturnValueOnce({
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    });
    // Patch event: inc attendeeCount, dec waitlistCount
    const patchPromo = {
      inc: jest.fn().mockReturnThis(),
      dec: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchPromo);
    // getDocument for event title in emit
    mockSanity.getDocument.mockResolvedValueOnce(makeEvent());

    const result = await broker.call(
      "community-events.cancelRsvp",
      { id: "evt-1" },
      { meta: { user: { id: "user-1" } } }
    );
    expect(result.success).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════
// DELETE
// ═════════════════════════════════════════════════════════════

describe("community-events.delete", () => {
  test("returns 404 for non-existent event", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(null);
    await expect(
      broker.call(
        "community-events.delete",
        { id: "nope" },
        { meta: { user: { id: "admin-1", role: "admin" } } }
      )
    ).rejects.toThrow(/not found/i);
  });

  test("hard-deletes (not soft) the event", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeEvent());
    mockSanity.delete.mockResolvedValueOnce({});
    const result = await broker.call(
      "community-events.delete",
      { id: "evt-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.success).toBe(true);
    expect(mockSanity.delete).toHaveBeenCalledWith("evt-1");
  });
});
