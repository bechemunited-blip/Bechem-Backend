// tests/unit/services/community-posts.spec.js
// Edge-case unit tests for fan-wall posts service
"use strict";

const { ServiceBroker } = require("moleculer");

// ── Sanity mock ──────────────────────────────────────────────
const mockSanity = {
  fetch: jest.fn(),
  create: jest.fn(),
  patch: jest.fn(() => ({
    set: jest.fn().mockReturnThis(),
    unset: jest.fn().mockReturnThis(),
    inc: jest.fn().mockReturnThis(),
    dec: jest.fn().mockReturnThis(),
    setIfMissing: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    commit: jest.fn().mockResolvedValue({}),
  })),
  delete: jest.fn(),
  getDocument: jest.fn(),
  transaction: jest.fn(),
};

jest.mock("../../../config/sanity", () => mockSanity);

// ── Helpers ──────────────────────────────────────────────────
const makePost = (overrides = {}) => ({
  _id: "post-1",
  _type: "fanPost",
  content: "Go Bechem!",
  authorId: "user-1",
  authorName: "Fan A",
  likes: [],
  likesCount: 0,
  flaggedBy: [],
  flagCount: 0,
  isPinned: false,
  isHidden: false,
  status: "active",
  ...overrides,
});

const userCtx = (id = "user-1", role = "fan", name = "Fan A") => ({
  meta: { user: { id, role, name } },
  params: {},
  emit: jest.fn(),
  call: jest.fn(),
});

const adminCtx = (id = "admin-1") =>
  userCtx(id, "admin", "Admin");

// ── Bootstrap ────────────────────────────────────────────────
let broker, service;

beforeAll(async () => {
  broker = new ServiceBroker({ logger: false });
  service = broker.createService(require("../../../services/community-posts.service"));
  await broker.start();
});

afterAll(() => broker.stop());

beforeEach(() => jest.clearAllMocks());

// ═════════════════════════════════════════════════════════════
// CREATE
// ═════════════════════════════════════════════════════════════

describe("community-posts.create", () => {
  test("rejects empty content (min length 1)", async () => {
    const ctx = userCtx();
    ctx.params = { content: "" };
    await expect(
      broker.call("community-posts.create", ctx.params, { meta: ctx.meta })
    ).rejects.toThrow();
  });

  test("rejects content exceeding 500 chars", async () => {
    const ctx = userCtx();
    ctx.params = { content: "x".repeat(501) };
    await expect(
      broker.call("community-posts.create", ctx.params, { meta: ctx.meta })
    ).rejects.toThrow();
  });

  test("accepts exactly 500 chars", async () => {
    mockSanity.create.mockResolvedValueOnce(makePost({ content: "x".repeat(500) }));
    const result = await broker.call(
      "community-posts.create",
      { content: "x".repeat(500) },
      { meta: { user: { id: "user-1", name: "Fan A" } } }
    );
    expect(result.success).toBe(true);
  });

  test("sets default values for optional fields", async () => {
    mockSanity.create.mockResolvedValueOnce(makePost());
    await broker.call(
      "community-posts.create",
      { content: "Hello" },
      { meta: { user: { id: "user-1", name: "Fan A" } } }
    );
    const createdDoc = mockSanity.create.mock.calls[0][0];
    expect(createdDoc.imageUrl).toBeNull();
    expect(createdDoc.fixtureId).toBeNull();
    expect(createdDoc.likes).toEqual([]);
    expect(createdDoc.likesCount).toBe(0);
    expect(createdDoc.isPinned).toBe(false);
    expect(createdDoc.isHidden).toBe(false);
    expect(createdDoc.status).toBe("active");
  });
});

// ═════════════════════════════════════════════════════════════
// GET
// ═════════════════════════════════════════════════════════════

describe("community-posts.get", () => {
  test("returns 404 for non-existent post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(null);
    await expect(
      broker.call("community-posts.get", { id: "no-such-id" })
    ).rejects.toThrow(/not found/i);
  });

  test("returns 404 for deleted post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ status: "deleted" }));
    await expect(
      broker.call("community-posts.get", { id: "post-1" })
    ).rejects.toThrow(/not found/i);
  });

  test("returns 404 if _type mismatch", async () => {
    mockSanity.getDocument.mockResolvedValueOnce({ _id: "x", _type: "comment" });
    await expect(
      broker.call("community-posts.get", { id: "x" })
    ).rejects.toThrow(/not found/i);
  });
});

// ═════════════════════════════════════════════════════════════
// UPDATE — ownership & admin override
// ═════════════════════════════════════════════════════════════

describe("community-posts.update", () => {
  test("rejects update by non-owner non-admin", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ authorId: "user-1" }));
    await expect(
      broker.call(
        "community-posts.update",
        { id: "post-1", content: "hacked" },
        { meta: { user: { id: "user-2", role: "fan" } } }
      )
    ).rejects.toThrow(/your own/i);
  });

  test("allows admin to update others' post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ authorId: "user-1" }));
    const patchChain = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue(makePost({ content: "admin-edit" })),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.update",
      { id: "post-1", content: "admin-edit" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.success).toBe(true);
  });

  test("rejects update on deleted post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ status: "deleted" }));
    await expect(
      broker.call(
        "community-posts.update",
        { id: "post-1", content: "revive" },
        { meta: { user: { id: "user-1", role: "fan" } } }
      )
    ).rejects.toThrow(/not found/i);
  });
});

// ═════════════════════════════════════════════════════════════
// DELETE — ownership & admin override
// ═════════════════════════════════════════════════════════════

describe("community-posts.delete", () => {
  test("rejects delete by non-owner non-admin", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ authorId: "user-1" }));
    await expect(
      broker.call(
        "community-posts.delete",
        { id: "post-1" },
        { meta: { user: { id: "user-2", role: "fan" } } }
      )
    ).rejects.toThrow(/your own/i);
  });

  test("allows admin to delete others' post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ authorId: "user-1" }));
    const patchChain = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.delete",
      { id: "post-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.success).toBe(true);
  });

  test("rejects deleting already-deleted post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ status: "deleted" }));
    await expect(
      broker.call(
        "community-posts.delete",
        { id: "post-1" },
        { meta: { user: { id: "user-1", role: "fan" } } }
      )
    ).rejects.toThrow(/not found/i);
  });
});

// ═════════════════════════════════════════════════════════════
// LIKE — toggle behaviour
// ═════════════════════════════════════════════════════════════

describe("community-posts.like", () => {
  test("likes a post when not previously liked", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ likes: [] }));
    const patchChain = {
      setIfMissing: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      inc: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.like",
      { id: "post-1" },
      { meta: { user: { id: "user-1" } } }
    );
    expect(result.liked).toBe(true);
  });

  test("unlikes when already liked", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ likes: ["user-1"] }));
    const patchChain = {
      unset: jest.fn().mockReturnThis(),
      dec: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.like",
      { id: "post-1" },
      { meta: { user: { id: "user-1" } } }
    );
    expect(result.liked).toBe(false);
  });

  test("rejects like on non-active post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ status: "hidden" }));
    await expect(
      broker.call(
        "community-posts.like",
        { id: "post-1" },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/not found/i);
  });

  test("handles null likes array gracefully", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ likes: null }));
    const patchChain = {
      setIfMissing: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      inc: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.like",
      { id: "post-1" },
      { meta: { user: { id: "user-1" } } }
    );
    expect(result.liked).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════
// FLAG — auto-hide threshold
// ═════════════════════════════════════════════════════════════

describe("community-posts.flag", () => {
  test("rejects double-flag by same user", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePost({ flaggedBy: ["user-1"], flagCount: 1 })
    );
    await expect(
      broker.call(
        "community-posts.flag",
        { id: "post-1" },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/already flagged/i);
  });

  test("auto-hides at threshold (5 flags)", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePost({
        flaggedBy: ["u1", "u2", "u3", "u4"],
        flagCount: 4,
      })
    );
    const patchChain = {
      setIfMissing: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      inc: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.flag",
      { id: "post-1" },
      { meta: { user: { id: "user-5" } } }
    );
    expect(result.message).toMatch(/automatically hidden/i);
    // Verify set was called with isHidden: true
    expect(patchChain.set).toHaveBeenCalledWith({ isHidden: true, status: "hidden" });
  });

  test("does NOT auto-hide at 4 flags (below threshold)", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePost({ flaggedBy: ["u1", "u2", "u3"], flagCount: 3 })
    );
    const patchChain = {
      setIfMissing: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      inc: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.flag",
      { id: "post-1" },
      { meta: { user: { id: "user-4" } } }
    );
    expect(result.message).toMatch(/thank you/i);
    expect(patchChain.set).not.toHaveBeenCalled();
  });

  test("rejects flag on non-active post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ status: "hidden" }));
    await expect(
      broker.call(
        "community-posts.flag",
        { id: "post-1" },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/not found/i);
  });

  test("handles null flaggedBy gracefully", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePost({ flaggedBy: null, flagCount: 0 })
    );
    const patchChain = {
      setIfMissing: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      inc: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.flag",
      { id: "post-1" },
      { meta: { user: { id: "user-1" } } }
    );
    expect(result.success).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════
// PIN / HIDE — admin-only actions
// ═════════════════════════════════════════════════════════════

describe("community-posts.pin", () => {
  test("toggles pin on → off", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ isPinned: true }));
    const patchChain = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.pin",
      { id: "post-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.isPinned).toBe(false);
  });

  test("rejects pin on deleted post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makePost({ status: "deleted" }));
    await expect(
      broker.call(
        "community-posts.pin",
        { id: "post-1" },
        { meta: { user: { id: "admin-1", role: "admin" } } }
      )
    ).rejects.toThrow(/not found/i);
  });
});

describe("community-posts.hide", () => {
  test("toggles hide on → off and restores active status", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makePost({ isHidden: true, status: "hidden" })
    );
    const patchChain = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "community-posts.hide",
      { id: "post-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.isHidden).toBe(false);
    expect(patchChain.set).toHaveBeenCalledWith({ isHidden: false, status: "active" });
  });
});
