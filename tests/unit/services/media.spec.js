// tests/unit/services/media.spec.js
// Edge-case unit tests for media upload service
"use strict";

const { ServiceBroker } = require("moleculer");
const { MoleculerClientError } = require("moleculer").Errors;
const { Readable } = require("stream");

// ── Cloudinary mocks ─────────────────────────────────────────
const mockUploadWithFolderStructure = jest.fn();
const mockValidateFileSize = jest.fn();
const mockValidateFileType = jest.fn();
const mockDeleteFile = jest.fn();
const mockGetFileInfo = jest.fn();
const mockGenerateTransformationUrl = jest.fn();

jest.mock("../../../utils/cloudinary.utils", () => ({
  uploadWithFolderStructure: mockUploadWithFolderStructure,
  validateFileSize: mockValidateFileSize,
  validateFileType: mockValidateFileType,
  deleteFile: mockDeleteFile,
  getFileInfo: mockGetFileInfo,
  generateTransformationUrl: mockGenerateTransformationUrl,
}));

// ── Helpers ──────────────────────────────────────────────────
const makeStream = (data = "file-content") => {
  const buf = Buffer.from(data);
  const stream = new Readable({
    read() {
      if (buf.length > 0) {
        this.push(buf);
      }
      this.push(null);
    },
  });
  return stream;
};

const makeUploadCtx = (overrides = {}) => {
  const defaults = {
    params: makeStream("file-data"),
    meta: {
      user: { id: "user-1", email: "test@example.com" },
      filename: "test.jpg",
      mimetype: "image/jpeg",
      $multipart: { type: "image", entityType: "users", category: "photos" },
    },
    emit: jest.fn(),
  };

  const ctx = {
    ...defaults,
    ...overrides,
    meta: { ...defaults.meta, ...(overrides.meta || {}) },
  };

  // Deep-merge $multipart if provided
  if (overrides.meta && overrides.meta.$multipart) {
    ctx.meta.$multipart = {
      ...defaults.meta.$multipart,
      ...overrides.meta.$multipart,
    };
  }

  return ctx;
};

const cloudinaryResult = (overrides = {}) => ({
  public_id: "bufc/users/photos/test",
  secure_url: "https://res.cloudinary.com/bufc/users/photos/test.jpg",
  format: "jpg",
  resource_type: "image",
  size: 12345,
  ...overrides,
});

// ── Bootstrap ────────────────────────────────────────────────
let broker, service;

beforeAll(async () => {
  broker = new ServiceBroker({ logger: false });
  service = broker.createService(
    require("../../../services/media.service")
  );
  await broker.start();
});

afterAll(() => broker.stop());

afterEach(() => {
  jest.resetAllMocks();
});

// ═══════════════════════════════════════════════════════════════
// upload (multipart stream handler)
// ═══════════════════════════════════════════════════════════════
describe("media.upload", () => {
  const callUpload = (ctx) =>
    service.schema.actions.upload.handler.call(service, ctx);

  // 1. Missing filename
  test("throws NO_FILENAME when ctx.meta.filename is missing", async () => {
    const ctx = makeUploadCtx({ meta: { filename: undefined } });

    try {
      await callUpload(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("NO_FILENAME");
      expect(err.code).toBe(400);
    }
  });

  // 2. Missing entityType
  test("throws MISSING_PARAMS when entityType is missing", async () => {
    const ctx = makeUploadCtx({
      meta: { $multipart: { type: "image", category: "photos" } },
    });
    delete ctx.meta.$multipart.entityType;

    try {
      await callUpload(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("MISSING_PARAMS");
      expect(err.code).toBe(400);
    }
  });

  // 3. Missing category
  test("throws MISSING_PARAMS when category is missing", async () => {
    const ctx = makeUploadCtx({
      meta: { $multipart: { type: "image", entityType: "users" } },
    });
    delete ctx.meta.$multipart.category;

    try {
      await callUpload(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("MISSING_PARAMS");
      expect(err.code).toBe(400);
    }
  });

  // 4. Empty file (0 bytes)
  test("throws EMPTY_FILE when file stream yields 0 bytes", async () => {
    const emptyStream = new Readable({
      read() {
        this.push(null);
      },
    });
    const ctx = makeUploadCtx({ params: emptyStream });

    try {
      await callUpload(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("EMPTY_FILE");
      expect(err.code).toBe(400);
    }
  });

  // 5. Invalid type param
  test("throws INVALID_TYPE when type is not image/video/document/audio", async () => {
    const ctx = makeUploadCtx({
      meta: {
        $multipart: { type: "spreadsheet", entityType: "users", category: "files" },
      },
    });

    try {
      await callUpload(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("INVALID_TYPE");
      expect(err.code).toBe(400);
    }
  });

  // 6. validateFileType throws
  test("propagates error when validateFileType throws", async () => {
    mockValidateFileType.mockImplementation(() => {
      throw new MoleculerClientError(
        "Invalid file format",
        400,
        "INVALID_FORMAT"
      );
    });

    const ctx = makeUploadCtx();

    try {
      await callUpload(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.message).toBe("Invalid file format");
    }
  });

  // 7. validateFileSize throws
  test("propagates error when validateFileSize throws", async () => {
    mockValidateFileSize.mockImplementation(() => {
      throw new MoleculerClientError(
        "File too large",
        400,
        "FILE_TOO_LARGE"
      );
    });

    const ctx = makeUploadCtx();

    try {
      await callUpload(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.message).toBe("File too large");
    }
  });

  // 8. Cloudinary upload failure
  test("throws UPLOAD_FAILED when cloudinary upload rejects", async () => {
    mockUploadWithFolderStructure.mockRejectedValue(
      new Error("Cloudinary unavailable")
    );

    const ctx = makeUploadCtx();

    try {
      await callUpload(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("UPLOAD_FAILED");
      expect(err.message).toBe("Cloudinary unavailable");
    }
  });

  // 9. Successful upload returns correct shape
  test("returns correct response shape on successful upload", async () => {
    const mockResult = cloudinaryResult();
    mockUploadWithFolderStructure.mockResolvedValue(mockResult);

    const ctx = makeUploadCtx();
    const result = await callUpload(ctx);

    expect(result).toEqual({
      success: true,
      file: {
        id: mockResult.public_id,
        url: mockResult.secure_url,
        format: mockResult.format,
        resourceType: mockResult.resource_type,
        size: mockResult.size,
      },
    });
  });

  // 10. Emits media.uploaded event with correct payload
  test("emits media.uploaded event with correct payload on success", async () => {
    const mockResult = cloudinaryResult();
    mockUploadWithFolderStructure.mockResolvedValue(mockResult);

    const ctx = makeUploadCtx();
    await callUpload(ctx);

    expect(ctx.emit).toHaveBeenCalledWith("media.uploaded", {
      userId: "user-1",
      fileId: mockResult.public_id,
      fileUrl: mockResult.secure_url,
      type: "image",
      category: "photos",
      size: mockResult.size,
    });
  });
});

// ═══════════════════════════════════════════════════════════════
// uploadBase64
// ═══════════════════════════════════════════════════════════════
describe("media.uploadBase64", () => {
  const callUploadBase64 = (ctx) =>
    service.schema.actions.uploadBase64.handler.call(service, ctx);

  const makeBase64Ctx = (overrides = {}) => ({
    params: {
      base64String: "data:image/png;base64,iVBORw0KGgoAAAANS",
      type: "image",
      entityType: "users",
      category: "avatars",
      ...overrides,
    },
    meta: {
      user: { id: "user-1", email: "test@example.com" },
    },
    emit: jest.fn(),
  });

  // 11. Successful base64 upload returns correct shape
  test("returns correct response shape on successful upload", async () => {
    const mockResult = cloudinaryResult({ format: "png" });
    mockUploadWithFolderStructure.mockResolvedValue(mockResult);

    const ctx = makeBase64Ctx();
    const result = await callUploadBase64(ctx);

    expect(result).toEqual({
      success: true,
      file: {
        id: mockResult.public_id,
        url: mockResult.secure_url,
        format: mockResult.format,
        resourceType: mockResult.resource_type,
        size: mockResult.size,
      },
    });
  });

  // 12. Emits media.uploaded event on base64 upload
  test("emits media.uploaded event with correct payload", async () => {
    const mockResult = cloudinaryResult();
    mockUploadWithFolderStructure.mockResolvedValue(mockResult);

    const ctx = makeBase64Ctx();
    await callUploadBase64(ctx);

    expect(ctx.emit).toHaveBeenCalledWith("media.uploaded", {
      userId: "user-1",
      fileId: mockResult.public_id,
      fileUrl: mockResult.secure_url,
      type: "image",
      category: "avatars",
      size: mockResult.size,
    });
  });

  // 13. Cloudinary failure on base64 upload
  test("throws UPLOAD_FAILED when cloudinary rejects base64 upload", async () => {
    mockUploadWithFolderStructure.mockRejectedValue(
      new Error("Upload timeout")
    );

    const ctx = makeBase64Ctx();

    try {
      await callUploadBase64(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("UPLOAD_FAILED");
      expect(err.code).toBe(400);
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// delete
// ═══════════════════════════════════════════════════════════════
describe("media.delete", () => {
  const callDelete = (ctx) =>
    service.schema.actions.delete.handler.call(service, ctx);

  const makeDeleteCtx = (overrides = {}) => ({
    params: {
      publicId: "bufc/users/photos/test",
      resourceType: "image",
      ...overrides,
    },
    meta: {
      user: { id: "user-1", email: "test@example.com" },
    },
    emit: jest.fn(),
  });

  // 14. Successful deletion
  test("returns success:true when cloudinary confirms deletion", async () => {
    mockDeleteFile.mockResolvedValue({ result: "ok" });

    const ctx = makeDeleteCtx();
    const result = await callDelete(ctx);

    expect(result).toEqual({
      success: true,
      message: "File deleted successfully",
    });
  });

  // 15. File not found (result !== "ok")
  test("returns success:false when cloudinary result is not ok", async () => {
    mockDeleteFile.mockResolvedValue({ result: "not found" });

    const ctx = makeDeleteCtx();
    const result = await callDelete(ctx);

    expect(result).toEqual({
      success: false,
      message: "File not found",
    });
  });

  // 16. Cloudinary error on delete
  test("throws DELETE_FAILED 500 when cloudinary throws", async () => {
    mockDeleteFile.mockRejectedValue(new Error("Network error"));

    const ctx = makeDeleteCtx();

    try {
      await callDelete(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("DELETE_FAILED");
      expect(err.code).toBe(500);
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// getInfo
// ═══════════════════════════════════════════════════════════════
describe("media.getInfo", () => {
  const callGetInfo = (ctx) =>
    service.schema.actions.getInfo.handler.call(service, ctx);

  const makeInfoCtx = (overrides = {}) => ({
    params: {
      publicId: "bufc/users/photos/test",
      resourceType: "image",
      ...overrides,
    },
    meta: {},
  });

  // 17. Valid publicId returns file info
  test("returns file info for a valid publicId", async () => {
    const mockInfo = {
      public_id: "bufc/users/photos/test",
      secure_url: "https://res.cloudinary.com/bufc/users/photos/test.jpg",
      format: "jpg",
      resource_type: "image",
      bytes: 54321,
      width: 800,
      height: 600,
      created_at: "2026-01-15T10:30:00Z",
    };
    mockGetFileInfo.mockResolvedValue(mockInfo);

    const ctx = makeInfoCtx();
    const result = await callGetInfo(ctx);

    expect(result).toEqual({
      success: true,
      file: {
        id: mockInfo.public_id,
        url: mockInfo.secure_url,
        format: mockInfo.format,
        resourceType: mockInfo.resource_type,
        size: mockInfo.bytes,
        width: mockInfo.width,
        height: mockInfo.height,
        createdAt: mockInfo.created_at,
      },
    });
  });

  // 18. Non-existent publicId throws FILE_NOT_FOUND 404
  test("throws FILE_NOT_FOUND 404 when cloudinary cannot find the file", async () => {
    mockGetFileInfo.mockRejectedValue(new Error("Resource not found"));

    const ctx = makeInfoCtx({ publicId: "non/existent/file" });

    try {
      await callGetInfo(ctx);
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MoleculerClientError);
      expect(err.type).toBe("FILE_NOT_FOUND");
      expect(err.code).toBe(404);
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// getTransformedUrl
// ═══════════════════════════════════════════════════════════════
describe("media.getTransformedUrl", () => {
  const callGetTransformedUrl = (ctx) =>
    service.schema.actions.getTransformedUrl.handler.call(service, ctx);

  // 19. Returns transformed URL with transformations
  test("returns transformed URL with provided transformations", async () => {
    const expectedUrl =
      "https://res.cloudinary.com/bufc/image/upload/w_300,h_300/test.jpg";
    mockGenerateTransformationUrl.mockReturnValue(expectedUrl);

    const ctx = {
      params: {
        publicId: "bufc/users/photos/test",
        transformations: { width: 300, height: 300, crop: "fill" },
      },
      meta: {},
    };

    const result = await callGetTransformedUrl(ctx);

    expect(result).toEqual({
      success: true,
      url: expectedUrl,
    });
    expect(mockGenerateTransformationUrl).toHaveBeenCalledWith(
      "bufc/users/photos/test",
      { width: 300, height: 300, crop: "fill" }
    );
  });

  // 20. Works with empty/undefined transformations (defaults to {})
  test("works with undefined transformations, defaulting to empty object", async () => {
    const expectedUrl =
      "https://res.cloudinary.com/bufc/image/upload/test.jpg";
    mockGenerateTransformationUrl.mockReturnValue(expectedUrl);

    const ctx = {
      params: {
        publicId: "bufc/users/photos/test",
        transformations: undefined,
      },
      meta: {},
    };

    const result = await callGetTransformedUrl(ctx);

    expect(result).toEqual({
      success: true,
      url: expectedUrl,
    });
    expect(mockGenerateTransformationUrl).toHaveBeenCalledWith(
      "bufc/users/photos/test",
      {}
    );
  });
});
