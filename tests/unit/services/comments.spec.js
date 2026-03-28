// tests/unit/services/comments.spec.js
// Edge-case unit tests for polymorphic comments + replies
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
};

jest.mock("../../../config/sanity", () => mockSanity);

// ── Helpers ──────────────────────────────────────────────────
const makeComment = (overrides = {}) => ({
  _id: "comment-1",
  _type: "comment",
  content: "Great post!",
  authorId: "user-1",
  authorName: "Fan A",
  entityType: "fan_post",
  entityId: "post-1",
  parentCommentId: null,
  likes: [],
  likesCount: 0,
  isHidden: false,
  status: "active",
  ...overrides,
});

// ── Bootstrap ────────────────────────────────────────────────
let broker;

beforeAll(async () => {
  broker = new ServiceBroker({ logger: false });
  broker.createService(require("../../../services/comments.service"));
  await broker.start();
});

afterAll(() => broker.stop());

beforeEach(() => jest.clearAllMocks());

// ═════════════════════════════════════════════════════════════
// CREATE — nesting limit
// ═════════════════════════════════════════════════════════════

describe("comments.create", () => {
  test("rejects reply to a reply (nesting limit = 1 level)", async () => {
    // Parent comment is itself a reply (has parentCommentId)
    mockSanity.getDocument.mockResolvedValueOnce(
      makeComment({ _id: "reply-1", parentCommentId: "comment-1" })
    );

    await expect(
      broker.call(
        "comments.create",
        {
          content: "Nested reply",
          entityType: "fan_post",
          entityId: "post-1",
          parentCommentId: "reply-1",
        },
        { meta: { user: { id: "user-2", name: "Fan B" } } }
      )
    ).rejects.toThrow(/cannot reply to a reply/i);
  });

  test("rejects reply when parent comment not found", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(null);

    await expect(
      broker.call(
        "comments.create",
        {
          content: "Reply to deleted",
          entityType: "fan_post",
          entityId: "post-1",
          parentCommentId: "deleted-comment",
        },
        { meta: { user: { id: "user-1", name: "Fan A" } } }
      )
    ).rejects.toThrow(/not found/i);
  });

  test("rejects reply to a deleted parent comment", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makeComment({ _id: "parent-1", status: "deleted" })
    );

    await expect(
      broker.call(
        "comments.create",
        {
          content: "Reply to deleted",
          entityType: "fan_post",
          entityId: "post-1",
          parentCommentId: "parent-1",
        },
        { meta: { user: { id: "user-1", name: "Fan A" } } }
      )
    ).rejects.toThrow(/not found/i);
  });

  test("increments commentsCount on fan_post entity", async () => {
    mockSanity.create.mockResolvedValueOnce(makeComment());
    const patchChain = {
      inc: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    await broker.call(
      "comments.create",
      { content: "Nice!", entityType: "fan_post", entityId: "post-1" },
      { meta: { user: { id: "user-1", name: "Fan A" } } }
    );
    expect(mockSanity.patch).toHaveBeenCalledWith("post-1");
    expect(patchChain.inc).toHaveBeenCalledWith({ commentsCount: 1 });
  });

  test("rejects content over 300 chars", async () => {
    await expect(
      broker.call(
        "comments.create",
        { content: "x".repeat(301), entityType: "fan_post", entityId: "post-1" },
        { meta: { user: { id: "user-1", name: "Fan A" } } }
      )
    ).rejects.toThrow();
  });

  test("accepts exactly 300 chars", async () => {
    mockSanity.create.mockResolvedValueOnce(makeComment({ content: "x".repeat(300) }));
    const patchChain = {
      inc: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "comments.create",
      { content: "x".repeat(300), entityType: "fan_post", entityId: "post-1" },
      { meta: { user: { id: "user-1", name: "Fan A" } } }
    );
    expect(result.success).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════
// UPDATE — ownership
// ═════════════════════════════════════════════════════════════

describe("comments.update", () => {
  test("rejects update by non-owner non-admin", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeComment({ authorId: "user-1" }));
    await expect(
      broker.call(
        "comments.update",
        { id: "comment-1", content: "hacked" },
        { meta: { user: { id: "user-2", role: "fan" } } }
      )
    ).rejects.toThrow(/your own/i);
  });

  test("allows admin to update others' comment", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeComment({ authorId: "user-1" }));
    const patchChain = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue(makeComment({ content: "admin-edit" })),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "comments.update",
      { id: "comment-1", content: "admin-edit" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.success).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════
// DELETE — commentsCount sync
// ═════════════════════════════════════════════════════════════

describe("comments.delete", () => {
  test("decrements commentsCount on parent fan_post", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makeComment({ entityType: "fan_post", entityId: "post-1" })
    );
    // soft delete patch
    const deletePatch = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(deletePatch);
    // decrement patch
    const decPatch = {
      dec: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(decPatch);

    await broker.call(
      "comments.delete",
      { id: "comment-1" },
      { meta: { user: { id: "user-1", role: "fan" } } }
    );
    expect(decPatch.dec).toHaveBeenCalledWith({ commentsCount: 1 });
  });

  test("rejects delete on already-deleted comment", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeComment({ status: "deleted" }));
    await expect(
      broker.call(
        "comments.delete",
        { id: "comment-1" },
        { meta: { user: { id: "user-1", role: "fan" } } }
      )
    ).rejects.toThrow(/not found/i);
  });
});

// ═════════════════════════════════════════════════════════════
// LIKE — toggle
// ═════════════════════════════════════════════════════════════

describe("comments.like", () => {
  test("likes when not previously liked", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeComment({ likes: [] }));
    const patchChain = {
      setIfMissing: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      inc: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "comments.like",
      { id: "comment-1" },
      { meta: { user: { id: "user-1" } } }
    );
    expect(result.liked).toBe(true);
  });

  test("unlikes when already liked", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeComment({ likes: ["user-1"] }));
    const patchChain = {
      unset: jest.fn().mockReturnThis(),
      dec: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "comments.like",
      { id: "comment-1" },
      { meta: { user: { id: "user-1" } } }
    );
    expect(result.liked).toBe(false);
  });

  test("rejects like on non-active comment", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeComment({ status: "deleted" }));
    await expect(
      broker.call(
        "comments.like",
        { id: "comment-1" },
        { meta: { user: { id: "user-1" } } }
      )
    ).rejects.toThrow(/not found/i);
  });
});

// ═════════════════════════════════════════════════════════════
// HIDE — admin toggle
// ═════════════════════════════════════════════════════════════

describe("comments.hide", () => {
  test("hides a visible comment", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(makeComment({ isHidden: false }));
    const patchChain = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "comments.hide",
      { id: "comment-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.isHidden).toBe(true);
    expect(patchChain.set).toHaveBeenCalledWith({ isHidden: true, status: "hidden" });
  });

  test("unhides a hidden comment and restores active status", async () => {
    mockSanity.getDocument.mockResolvedValueOnce(
      makeComment({ isHidden: true, status: "hidden" })
    );
    const patchChain = {
      set: jest.fn().mockReturnThis(),
      commit: jest.fn().mockResolvedValue({}),
    };
    mockSanity.patch.mockReturnValueOnce(patchChain);

    const result = await broker.call(
      "comments.hide",
      { id: "comment-1" },
      { meta: { user: { id: "admin-1", role: "admin" } } }
    );
    expect(result.isHidden).toBe(false);
    expect(patchChain.set).toHaveBeenCalledWith({ isHidden: false, status: "active" });
  });
});
