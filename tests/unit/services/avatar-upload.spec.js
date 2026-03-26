// tests/unit/services/avatar-upload.spec.js
// Edge-case unit tests for the uploadAvatar action (auth.service.js)
"use strict";

const { ServiceBroker } = require("moleculer");
const { MoleculerClientError } = require("moleculer").Errors;

// ── Extracted avatar service schema ─────────────────────────
// We extract only the uploadAvatar action and sanitizeUser method
// to avoid mocking the entire auth.service.js dependency tree.
const avatarServiceSchema = {
  name: "auth-avatar-test",
  methods: {
    sanitizeUser(user) {
      if (!user) return null;
      const { password, resetToken, refreshTokens, ...safe } = user;
      return safe;
    },
  },
  actions: {
    uploadAvatar: {
      auth: "required",
      async handler(ctx) {
        const userId = ctx.meta.user?.id;

        if (!userId) {
          throw new MoleculerClientError(
            "Authentication required",
            401,
            "UNAUTHORIZED"
          );
        }

        try {
          ctx.meta.$multipart = {
            ...(ctx.meta.$multipart || {}),
            type: "image",
            entityType: "users",
            category: "avatars",
          };

          const uploadResult = await ctx.call("media.upload", ctx.params, {
            meta: ctx.meta,
          });

          if (!uploadResult.success) {
            throw new MoleculerClientError(
              "Avatar upload failed",
              400,
              "UPLOAD_FAILED"
            );
          }

          const user = await ctx.call("user.model.updateById", {
            id: userId,
            avatar: uploadResult.file.url,
          });

          this.logger.info(`Avatar uploaded for user ${userId}: ${uploadResult.file.url}`);

          return {
            success: true,
            message: "Avatar uploaded successfully",
            user: this.sanitizeUser(user),
          };
        } catch (error) {
          this.logger.error("Avatar upload failed:", error);
          throw new MoleculerClientError(
            error.message || "Avatar upload failed",
            error.code || 400,
            error.type || "AVATAR_UPLOAD_FAILED"
          );
        }
      },
    },
  },
};

// ── Helpers ──────────────────────────────────────────────────
const mockCtxCall = jest.fn();

const makeCtx = (userId = "user-1") => ({
  params: "fake-stream",
  meta: {
    user: userId ? { id: userId, email: "test@example.com" } : null,
    filename: "avatar.jpg",
    mimetype: "image/jpeg",
    $multipart: {},
  },
  call: mockCtxCall,
  emit: jest.fn(),
});

const successUploadResult = {
  success: true,
  file: { url: "https://res.cloudinary.com/demo/image/upload/avatar-user-1.jpg" },
};

const updatedUser = {
  _id: "user-1",
  email: "test@example.com",
  name: "Test User",
  avatar: "https://res.cloudinary.com/demo/image/upload/avatar-user-1.jpg",
  password: "hashed-secret",
};

// ── Bootstrap ────────────────────────────────────────────────
let broker, service, handler;

beforeAll(async () => {
  broker = new ServiceBroker({ logger: false });
  service = broker.createService(avatarServiceSchema);
  await broker.start();
  // Grab the raw handler bound to the service instance so ctx.call stays mocked
  handler = avatarServiceSchema.actions.uploadAvatar.handler.bind(service);
});

afterAll(() => broker.stop());

afterEach(() => {
  jest.clearAllMocks();
});

// ── Tests ────────────────────────────────────────────────────
describe("uploadAvatar action", () => {

  // 1. Unauthenticated: user exists but id is undefined
  test("rejects with 401 UNAUTHORIZED when ctx.meta.user.id is undefined", async () => {
    const ctx = makeCtx(undefined);
    ctx.meta.user = { email: "test@example.com" }; // no id property

    await expect(handler(ctx)).rejects.toMatchObject({
      code: 401,
      type: "UNAUTHORIZED",
    });

    expect(mockCtxCall).not.toHaveBeenCalled();
  });

  // 2. Unauthenticated: user is null
  test("rejects with 401 UNAUTHORIZED when ctx.meta.user is null", async () => {
    const ctx = makeCtx(null);

    await expect(handler(ctx)).rejects.toMatchObject({
      code: 401,
      type: "UNAUTHORIZED",
    });

    expect(mockCtxCall).not.toHaveBeenCalled();
  });

  // 3. media.upload returns {success: false}
  test("rejects with 400 UPLOAD_FAILED when media.upload returns success:false", async () => {
    const ctx = makeCtx("user-1");
    mockCtxCall.mockResolvedValueOnce({ success: false });

    await expect(handler(ctx)).rejects.toMatchObject({
      code: 400,
      type: "UPLOAD_FAILED",
    });

    // Should have called media.upload but not user.model.updateById
    expect(mockCtxCall).toHaveBeenCalledTimes(1);
    expect(mockCtxCall).toHaveBeenCalledWith("media.upload", "fake-stream", {
      meta: expect.objectContaining({
        $multipart: expect.objectContaining({
          type: "image",
          entityType: "users",
          category: "avatars",
        }),
      }),
    });
  });

  // 4. media.upload throws → rethrows as AVATAR_UPLOAD_FAILED
  test("rethrows media.upload error as AVATAR_UPLOAD_FAILED", async () => {
    const ctx = makeCtx("user-1");
    mockCtxCall.mockRejectedValueOnce(new Error("Storage service down"));

    await expect(handler(ctx)).rejects.toMatchObject({
      code: 400,
      type: "AVATAR_UPLOAD_FAILED",
      message: "Storage service down",
    });
  });

  // 5. Successful upload sets correct $multipart metadata
  test("calls media.upload with correct multipart metadata", async () => {
    const ctx = makeCtx("user-1");
    mockCtxCall
      .mockResolvedValueOnce(successUploadResult)   // media.upload
      .mockResolvedValueOnce(updatedUser);           // user.model.updateById

    await handler(ctx);

    expect(ctx.meta.$multipart).toEqual(
      expect.objectContaining({
        type: "image",
        entityType: "users",
        category: "avatars",
      })
    );

    expect(mockCtxCall).toHaveBeenNthCalledWith(
      1,
      "media.upload",
      "fake-stream",
      { meta: ctx.meta }
    );
  });

  // 6. Successful upload calls user.model.updateById with correct args
  test("calls user.model.updateById with userId and avatar URL", async () => {
    const ctx = makeCtx("user-1");
    mockCtxCall
      .mockResolvedValueOnce(successUploadResult)
      .mockResolvedValueOnce(updatedUser);

    await handler(ctx);

    expect(mockCtxCall).toHaveBeenNthCalledWith(2, "user.model.updateById", {
      id: "user-1",
      avatar: "https://res.cloudinary.com/demo/image/upload/avatar-user-1.jpg",
    });
  });

  // 7. Successful upload returns sanitized user (no password)
  test("returns success response with sanitized user (password stripped)", async () => {
    const ctx = makeCtx("user-1");
    mockCtxCall
      .mockResolvedValueOnce(successUploadResult)
      .mockResolvedValueOnce(updatedUser);

    const result = await handler(ctx);

    expect(result).toEqual({
      success: true,
      message: "Avatar uploaded successfully",
      user: expect.objectContaining({
        _id: "user-1",
        email: "test@example.com",
        avatar: "https://res.cloudinary.com/demo/image/upload/avatar-user-1.jpg",
      }),
    });

    // password must not leak into the response
    expect(result.user).not.toHaveProperty("password");
  });

  // 8. user.model.updateById fails after upload → propagates error
  test("propagates error when user.model.updateById fails after successful upload", async () => {
    const ctx = makeCtx("user-1");
    mockCtxCall
      .mockResolvedValueOnce(successUploadResult)                       // media.upload OK
      .mockRejectedValueOnce(new Error("Database write failed"));       // updateById fails

    await expect(handler(ctx)).rejects.toMatchObject({
      code: 400,
      type: "AVATAR_UPLOAD_FAILED",
      message: "Database write failed",
    });

    // Both calls should have been attempted
    expect(mockCtxCall).toHaveBeenCalledTimes(2);
  });
});
